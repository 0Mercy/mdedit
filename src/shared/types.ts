export type ViewMode = 'preview' | 'live' | 'split' | 'editor'

export type SidebarTab = 'files' | 'outline'

export type LineEnding = 'lf' | 'crlf'

export interface FileTreeNode {
  name: string
  path: string
  type: 'file' | 'directory'
  children?: FileTreeNode[]
}

export interface OpenedDocument {
  repository?: string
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

export interface UiState {
  sidebarOpen: boolean
  sidebarWidth: number
  viewMode: ViewMode
  splitRatio: number
}

export interface AppSettings {
  autoUpdateEnabled: boolean
  outlineDefaultOpen: boolean
  defaultViewMode: ViewMode
  visibleViewModes: ViewMode[]
  appVersion: string
  recentFolders: string[]
  uiState: UiState
}

export type OpenRecentFolderResponse =
  | { ok: true; rootDir: string; tree: FileTreeNode[]; recentFolders: string[]; document?: OpenedDocument }
  | { ok: false; message: string; recentFolders: string[] }

export type FileMutationResponse =
  | { ok: true; document: OpenedDocument; tree: FileTreeNode[] }
  | { ok: false; message: string }

export type RenameFileResponse =
  | { ok: true; oldPath: string; newPath: string; newName: string; tree: FileTreeNode[] }
  | { ok: false; message: string }

export type DeleteFileResponse =
  | { ok: true; deletedPath: string; tree: FileTreeNode[] }
  | { ok: false; message: string }

export type CreateFolderResponse =
  | { ok: true; folderPath: string; tree: FileTreeNode[] }
  | { ok: false; message: string }

export type SaveImageResponse =
  | { ok: true; relativePath: string }
  | { ok: false; message: string }

export type ExportPdfResponse =
  | { ok: true; outputPath: string }
  | { ok: false; canceled?: boolean; message?: string }

export type ExternalFileChangeEvent =
  | { kind: 'modified'; path: string; document: OpenedDocument }
  | { kind: 'deleted'; path: string }

export interface ExternalTreeChangeEvent {
  rootDir: string
  tree: FileTreeNode[]
}

export type OpenDroppedResponse =
  | { ok: true; kind: 'folder'; rootDir: string; tree: FileTreeNode[]; recentFolders: string[] }
  | {
      ok: true
      kind: 'file'
      rootDir: string
      tree: FileTreeNode[]
      result: ReadDocumentResult
      recentFolders: string[]
    }
  | { ok: false; message: string }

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
  openDroppedPath: (targetPath: string) => Promise<OpenDroppedResponse>
  getPathForDroppedFile: (file: File) => string
  consumePendingOpenFile: () => Promise<string | null>
  onOpenFileFromOs: (callback: (filePath: string) => void) => () => void
  readFile: (filePath: string) => Promise<ReadDocumentResult>
  saveFile: (req: SaveDocumentRequest) => Promise<SaveDocumentResult>
  createMarkdownFile: (dirPath: string, fileName: string) => Promise<FileMutationResponse>
  createFolder: (dirPath: string, folderName: string) => Promise<CreateFolderResponse>
  renameMarkdownFile: (
    oldPath: string,
    newName: string,
    rootDir: string
  ) => Promise<RenameFileResponse>
  deleteMarkdownFile: (filePath: string, rootDir: string) => Promise<DeleteFileResponse>
  saveClipboardImage: (
    currentFilePath: string,
    base64Data: string,
    ext?: string
  ) => Promise<SaveImageResponse>
  exportPdf: (bodyHtml: string, cssText: string, defaultPath?: string) => Promise<ExportPdfResponse>
  readTree: (rootDir: string) => Promise<FileTreeNode[]>
  openRelativeLink: (
    currentFilePath: string,
    href: string,
    currentRootDir: string | null
  ) => Promise<OpenLinkResponse>
  openExternalUrl: (url: string) => Promise<void>
  openRecentFolder: (dirPath: string) => Promise<OpenRecentFolderResponse>
  rememberRecentFile: (dirPath: string, filePath: string) => Promise<void>
  removeRecentFolder: (dirPath: string) => Promise<string[]>
  clearRecentFolders: () => Promise<string[]>
  onNavigateBack: (callback: () => void) => () => void
  confirmCloseResponse: (allowClose: boolean) => void
  onCloseRequested: (callback: () => void) => () => void
  getSettings: () => Promise<AppSettings>
  setAutoUpdate: (enabled: boolean) => Promise<AppSettings>
  setOutlineDefaultOpen: (enabled: boolean) => Promise<AppSettings>
  setViewPreferences: (visible: ViewMode[], preferred: ViewMode) => Promise<AppSettings>
  saveUiState: (partial: Partial<UiState>) => Promise<void>
  setWatchedTargets: (
    filePath: string | null,
    fileMtimeMs: number | null,
    rootDir: string | null
  ) => Promise<void>
  onExternalFileChanged: (callback: (event: ExternalFileChangeEvent) => void) => () => void
  onExternalTreeChanged: (callback: (event: ExternalTreeChangeEvent) => void) => () => void
  checkForUpdates: () => Promise<void>
  downloadUpdate: () => Promise<void>
  installUpdate: () => Promise<void>
  onUpdateStatus: (callback: (status: UpdateStatus) => void) => () => void
}
