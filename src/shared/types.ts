export type ViewMode = 'split' | 'editor' | 'preview'

export type LineEnding = 'lf' | 'crlf'

export interface FileTreeNode {
  name: string
  path: string
  type: 'file' | 'directory'
  children?: FileTreeNode[]
}

export interface OpenedDocument {
  path: string
  name: string
  content: string
  hasBom: boolean
  lineEnding: LineEnding
  mtimeMs: number
  size: number
}

export type ReadDocumentResult =
  | { ok: true; document: OpenedDocument }
  | {
      ok: false
      reason: 'unsupported_encoding' | 'not_found' | 'permission_denied' | 'error'
      message: string
    }

export interface SaveDocumentRequest {
  path: string
  content: string
  hasBom: boolean
  lineEnding: LineEnding
  expectedMtimeMs: number
  force?: boolean
}

export type SaveDocumentResult =
  | { ok: true; mtimeMs: number; size: number }
  | {
      ok: false
      reason: 'conflict' | 'not_found' | 'permission_denied' | 'error'
      message: string
      currentMtimeMs?: number
    }

export interface OpenFolderResponse {
  rootDir: string
  tree: FileTreeNode[]
}

export interface OpenFileResponse {
  rootDir: string
  tree: FileTreeNode[]
  result: ReadDocumentResult
}

export type OpenLinkResponse =
  | { ok: true; kind: 'markdown'; document: OpenedDocument; rootDir?: string; tree?: FileTreeNode[] }
  | { ok: true; kind: 'external' }
  | {
      ok: false
      reason: 'unsupported_file' | 'not_found' | 'unsupported_encoding' | 'permission_denied' | 'error'
      message: string
    }

export type UnsavedPromptChoice = 'save' | 'discard' | 'cancel'

export interface AppSettings {
  autoUpdateEnabled: boolean
  appVersion: string
  recentFolders: string[]
}

export type OpenRecentFolderResponse =
  | { ok: true; rootDir: string; tree: FileTreeNode[]; recentFolders: string[] }
  | { ok: false; message: string; recentFolders: string[] }

export type UpdateState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error'

export interface UpdateStatus {
  state: UpdateState
  version?: string
  progress?: number
  message?: string
}

export interface MdeditApi {
  openFileDialog: () => Promise<OpenFileResponse | null>
  openFileByPath: (filePath: string) => Promise<OpenFileResponse>
  openFolderDialog: () => Promise<OpenFolderResponse | null>
  consumePendingOpenFile: () => Promise<string | null>
  onOpenFileFromOs: (callback: (filePath: string) => void) => () => void
  readFile: (filePath: string) => Promise<ReadDocumentResult>
  saveFile: (req: SaveDocumentRequest) => Promise<SaveDocumentResult>
  readTree: (rootDir: string) => Promise<FileTreeNode[]>
  openRelativeLink: (
    currentFilePath: string,
    href: string,
    currentRootDir: string | null
  ) => Promise<OpenLinkResponse>
  openExternalUrl: (url: string) => Promise<void>
  openRecentFolder: (dirPath: string) => Promise<OpenRecentFolderResponse>
  removeRecentFolder: (dirPath: string) => Promise<string[]>
  clearRecentFolders: () => Promise<string[]>
  confirmCloseResponse: (allowClose: boolean) => void
  onCloseRequested: (callback: () => void) => () => void
  getSettings: () => Promise<AppSettings>
  setAutoUpdate: (enabled: boolean) => Promise<AppSettings>
  checkForUpdates: () => Promise<void>
  installUpdate: () => Promise<void>
  onUpdateStatus: (callback: (status: UpdateStatus) => void) => () => void
}
