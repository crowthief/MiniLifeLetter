import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  BrowserWindow, Menu, Notification, app, dialog, ipcMain, protocol, session as electronSession, shell
} from 'electron'
import { decryptBackup, inspectBackup, isEncryptedBackup } from './backup'
import { Session } from './session'
import { loadSettings, sanitize, saveSettings } from './settings'
import { DEFAULT_SETTINGS, Settings } from '../shared/types'

// Settings belong to the selected account (its own folder). Defaults apply on the login screen.
let settings: Settings = DEFAULT_SETTINGS
const loadActive = (): void => {
  const p = sess.settingsPath
  settings = p ? loadSettings(p) : DEFAULT_SETTINGS
}
// Packaged: copied to resources/ by electron-builder. Dev: read from assets/ and src/renderer/src/fonts/.
const iconPath = app.isPackaged ? join(process.resourcesPath, 'icon.png') : join(app.getAppPath(), 'assets/icon.png')
const fontsDir = app.isPackaged ? join(process.resourcesPath, 'fonts') : join(app.getAppPath(), 'src/renderer/src/fonts')
let win: BrowserWindow | null = null
let idleTimer: NodeJS.Timeout | null = null

let pendingRestore: { token: string; filePath: string; encrypted: boolean; password?: string } | null = null

const sess = new Session(app.getPath('userData'), () => {
  pendingRestore = null
  // The window is already destroyed when the app locks on close.
  if (win && !win.isDestroyed()) win.webContents.send('locked')
})

function resetIdle(): void {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = setTimeout(() => sess.lock(), settings.idleMinutes * 60 * 1000)
}

// Checks every 30s; fires once per day at the chosen time (needs the app to be running).
let lastReminderDay = ''
function startReminder(): void {
  setInterval(() => {
    if (!settings.reminder) return
    const n = new Date()
    const hm = `${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}`
    const day = n.toDateString()
    if (hm !== settings.reminder || day === lastReminderDay) return
    lastReminderDay = day
    new Notification({ title: 'MiniLifeLetter', icon: iconPath, body: 'وقت نوشتن خاطره‌ی امروز است.' }).show()
  }, 30_000)
}

function registerIpc(): void {
  const guard = <A extends unknown[], R>(fn: (...a: A) => R) =>
    (_e: Electron.IpcMainInvokeEvent, ...a: A): R => {
      resetIdle()
      return fn(...a)
    }
  ipcMain.handle('getSettings', () => { loadActive(); return settings })
  ipcMain.handle('setSettings', (_e, s: unknown) => {
    settings = sanitize(s)
    if (sess.settingsPath) saveSettings(sess.settingsPath, settings)
    resetIdle()
    return settings
  })
  ipcMain.handle('backup', guard(async (opts: { password: string; useAccountPassword?: boolean }) => {
    const password = typeof opts?.password === 'string' ? opts.password : ''
    const r = await sess.backup(password, Boolean(opts?.useAccountPassword))
    if (!r.ok) return r
    const d = await dialog.showSaveDialog(win!, {
      defaultPath: `MiniLifeLetter-${new Date().toISOString().slice(0, 10)}.mlbackup`,
      filters: [{ name: 'پشتیبان MiniLifeLetter', extensions: ['mlbackup'] }]
    })
    if (d.canceled || !d.filePath) return { ok: true, value: false }
    try {
      writeFileSync(d.filePath, r.value)
      return { ok: true, value: true }
    } catch {
      return { ok: false, error: 'IO_ERROR' }
    }
  }))
  ipcMain.handle('pickRestore', guard(async () => {
    pendingRestore = null
    const d = await dialog.showOpenDialog(win!, {
      properties: ['openFile'], filters: [{ name: 'پشتیبان MiniLifeLetter', extensions: ['mlbackup'] }]
    })
    if (d.canceled || !d.filePaths[0]) return { ok: true, value: null }
    let file: Buffer
    try {
      file = readFileSync(d.filePaths[0])
    } catch {
      return { ok: false, error: 'IO_ERROR' }
    }
    try {
      const meta = inspectBackup(file)
      const token = randomUUID()
      pendingRestore = { token, filePath: d.filePaths[0], encrypted: isEncryptedBackup(file) }
      return { ok: true, value: { token, ...meta } }
    } catch {
      return { ok: false, error: 'BAD_BACKUP' }
    }
  }))
  ipcMain.handle('unlockBackup', guard(async (token: string, password: string) => {
    const pending = pendingRestore
    if (!pending || pending.token !== String(token)) return { ok: false, error: 'BAD_BACKUP' }
    let file: Buffer
    try {
      file = readFileSync(pending.filePath)
    } catch {
      pendingRestore = null
      return { ok: false, error: 'IO_ERROR' }
    }
    try {
      const unpacked = await decryptBackup(file, String(password))
      pending.password = String(password)
      return { ok: true, value: { token: pending.token, ...unpacked.meta } }
    } catch (e) {
      const m = e instanceof Error ? e.message : ''
      return { ok: false, error: m === 'WRONG_BACKUP_PASSWORD' ? 'WRONG_BACKUP_PASSWORD' : 'BAD_BACKUP' }
    }
  }))
  ipcMain.handle('confirmRestoreAsAccount', guard(async (token: string, name: string, color: string) => {
    const pending = pendingRestore
    if (!pending || pending.token !== String(token)) return { ok: false, error: 'BAD_BACKUP' }
    if (pending.encrypted && !pending.password) return { ok: false, error: 'WRONG_BACKUP_PASSWORD' }
    let file: Buffer
    try {
      file = readFileSync(pending.filePath)
    } catch {
      pendingRestore = null
      return { ok: false, error: 'IO_ERROR' }
    }
    const r = await sess.restoreAsNewAccount(String(name), String(color), file, pending.password)
    if (r.ok || r.error !== 'BAD_NAME') pendingRestore = null
    if (r.ok) loadActive()
    return r
  }))
  ipcMain.handle('exportPdf', guard(async (html: string) => {
    if (!sess.status().unlocked) return { ok: false, error: 'LOCKED' }
    const d = await dialog.showSaveDialog(win!, {
      defaultPath: 'MiniLifeLetter.pdf', filters: [{ name: 'PDF', extensions: ['pdf'] }]
    })
    if (d.canceled || !d.filePath) return { ok: true, value: false }
    try {
      const inlined = String(html).replace(/mll:\/\/a\/([0-9a-f-]{36})/g, (_m, id: string) => {
        const img = sess.image(id)
        return img ? `data:${img.mime};base64,${img.data.toString('base64')}` : ''
      })
      const pdf = await renderPdf(inlined, settings.font)
      writeFileSync(d.filePath, pdf)
      return { ok: true, value: true }
    } catch {
      return { ok: false, error: 'IO_ERROR' }
    }
  }))
  ipcMain.handle('exportMarkdown', guard(async (content: string) => {
    if (!sess.status().unlocked) return { ok: false, error: 'LOCKED' }
    const d = await dialog.showSaveDialog(win!, {
      defaultPath: `MiniLifeLetter-${new Date().toISOString().slice(0, 10)}.md`,
      filters: [{ name: 'Markdown', extensions: ['md'] }]
    })
    if (d.canceled || !d.filePath) return { ok: true, value: false }
    try {
      writeFileSync(d.filePath, String(content), 'utf8')
      return { ok: true, value: true }
    } catch {
      return { ok: false, error: 'IO_ERROR' }
    }
  }))
  ipcMain.handle('status', guard(() => sess.status()))
  ipcMain.handle('selectAccount', guard((id: string) => { const r = sess.select(String(id)); loadActive(); return r }))
  ipcMain.handle('createAccount', guard(async (n: string, c: string, p: string) => {
    const r = await sess.create(String(n), String(c), String(p))
    loadActive()
    return r
  }))
  ipcMain.handle('adoptLegacy', guard((n: string, c: string) => { const r = sess.adoptLegacy(String(n), String(c)); loadActive(); return r }))
  ipcMain.handle('deleteAccount', guard((p: string) => sess.deleteAccount(String(p))))
  ipcMain.handle('changePassword', guard((o: string, n: string) => sess.changePassword(String(o), String(n))))
  ipcMain.handle('unlock', guard((p: string) => sess.unlock(String(p))))
  ipcMain.handle('unlockWithRecovery', guard((ph: string, np: string) => sess.recover(String(ph), String(np))))
  ipcMain.handle('lock', () => sess.lock())
  ipcMain.handle('listEntries', guard(() => sess.list()))
  ipcMain.handle('saveEntry', guard((i) => sess.save(i)))
  ipcMain.handle('trashEntry', guard((id: string) => sess.trash(String(id))))
  ipcMain.handle('listTrash', guard(() => sess.listTrash()))
  ipcMain.handle('restoreEntry', guard((id: string) => sess.restore(String(id))))
  ipcMain.handle('deleteForever', guard((id: string) => sess.deleteForever(String(id))))
  ipcMain.handle('addImage', guard((eid: string, mime: string, data: Uint8Array) =>
    sess.addImage(String(eid), String(mime), data)))
}

// Serves decrypted images to the renderer only while the app is unlocked.
function registerImageProtocol(): void {
  protocol.handle('mll', (req) => {
    const img = sess.image(new URL(req.url).pathname.slice(1))
    if (!img) return new Response(null, { status: 404 })
    return new Response(new Uint8Array(img.data), { headers: { 'Content-Type': img.mime } })
  })
}

protocol.registerSchemesAsPrivileged([{ scheme: 'mll', privileges: { secure: true, supportFetchAPI: true } }])

function pdfFontCss(font: Settings['font']): { fontFace: string; family: string } {
  try {
    if (font === 'vazirmatn') {
      const b64 = readFileSync(join(fontsDir, 'Vazirmatn.woff2')).toString('base64')
      return {
        fontFace: `@font-face{font-family:'Vazirmatn';src:url('data:font/woff2;base64,${b64}') format('woff2');font-weight:100 900;font-display:block}`,
        family: `'Vazirmatn', Tahoma, sans-serif`
      }
    }
    if (font === 'sahel') {
      const reg = readFileSync(join(fontsDir, 'Sahel.woff2')).toString('base64')
      const bold = readFileSync(join(fontsDir, 'Sahel-Bold.woff2')).toString('base64')
      return {
        fontFace:
          `@font-face{font-family:'Sahel';src:url('data:font/woff2;base64,${reg}') format('woff2');font-weight:400;font-display:block}` +
          `@font-face{font-family:'Sahel';src:url('data:font/woff2;base64,${bold}') format('woff2');font-weight:700;font-display:block}`,
        family: `'Sahel', Tahoma, sans-serif`
      }
    }
  } catch {
    // Fall back gracefully to Tahoma if font files are unavailable.
  }
  return { fontFace: '', family: 'Tahoma, sans-serif' }
}

// Renders entry HTML in a hidden, script-less window. Journal text is untrusted HTML, so JS is off
// and the CSP blocks every network request (images and fonts come from data: URLs).
async function renderPdf(body: string, font: Settings['font']): Promise<Buffer> {
  const dir = mkdtempSync(join(tmpdir(), 'mll-pdf-'))
  const file = join(dir, 'index.html')
  const { fontFace, family } = pdfFontCss(font)
  const w = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true, offscreen: false } })
  try {
    const page = `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'">
<style>${fontFace}body{font-family:${family};line-height:1.95;font-size:11.5pt;color:#222;margin:0;padding:8pt 4pt}h1{font-size:17pt;margin:0 0 4pt}h2{font-size:14pt;margin:14pt 0 4pt}h3{font-size:12.5pt;margin:12pt 0 4pt}h4{font-size:11.5pt;margin:10pt 0 4pt}.export-section{margin-bottom:22pt}.section-heading{font-size:15pt;color:#6b8f71;border-bottom:1.5pt solid #6b8f71;padding-bottom:4pt;margin:0 0 14pt;page-break-after:avoid}p{margin:6pt 0}blockquote{margin:8pt 0;padding:2pt 12pt;border-inline-start:3pt solid #6b8f71;color:#555}pre{background:#f3f1ec;padding:8pt 10pt;border-radius:6pt;direction:ltr;text-align:left;white-space:pre-wrap;font-size:9.5pt}code{font-family:Consolas,monospace;background:#f3f1ec;padding:1pt 4pt;border-radius:3pt;font-size:10pt}pre code{background:none;padding:0}ul,ol{margin:6pt 0;padding-inline-start:18pt}hr{border:0;height:1px;background:#ddd;margin:12pt 0}article{page-break-inside:avoid;margin-bottom:26pt;padding-bottom:14pt;border-bottom:1px solid #e5e2dc}article:last-child{border-bottom:0}img{max-width:100%;border-radius:6pt;margin:6pt 0}small{color:#666;display:block;margin-bottom:8pt}</style>
</head><body>${body}</body></html>`
    writeFileSync(file, page, 'utf8')
    await w.loadFile(file)
    return await w.webContents.printToPDF({ pageSize: 'A4', printBackground: false })
  } finally {
    w.destroy()
    rmSync(dir, { recursive: true, force: true })
  }
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1000,
    height: 720,
    minWidth: 640,
    minHeight: 480,
    show: false,
    autoHideMenuBar: true, // Alt would reveal a hidden menu, so the menu is removed below instead
    icon: iconPath,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  win.once('ready-to-show', () => win?.show())
  win.on('minimize', () => sess.lock())
  win.on('closed', () => { win = null })
  // Block navigation and new windows; open external links in the system browser only for https.
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  if (process.env['ELECTRON_RENDERER_URL']) void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

app.whenReady().then(() => {
  electronSession.defaultSession.webRequest.onHeadersReceived((d, cb) => {
    const dev = !!process.env['ELECTRON_RENDERER_URL']
    const csp = dev
      ? "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws:; img-src 'self' data: blob: mll:"
      : "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: mll:; connect-src 'none'"
    cb({ responseHeaders: { ...d.responseHeaders, 'Content-Security-Policy': [csp] } })
  })
  Menu.setApplicationMenu(null)
  registerIpc()
  registerImageProtocol()
  createWindow()
  resetIdle()
  startReminder()
})

app.on('window-all-closed', () => {
  sess.lock()
  app.quit()
})
