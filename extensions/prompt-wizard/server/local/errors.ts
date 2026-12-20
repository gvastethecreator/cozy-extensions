export type LibraryErrorCode =
  | 'invalid'
  | 'conflict'
  | 'not_found'
  | 'too_large'
  | 'read_only'
  | 'cancelled';

/** English texts for the server's log and for agents. The browser translates by `reason`. */
export const LIBRARY_MESSAGES = {
  newerVersion: 'The library was saved by a newer version of Prompt Wizard. Nothing was changed.',
  revisionCorrupt: 'The saved revision is damaged and was not rewritten.',
  projectChangedRefresh:
    'The project changed in another session. Refresh the library before saving; nothing was overwritten.',
  projectChanged: 'The project changed in another session. Nothing was overwritten.',
  inboxExists: 'The No project tray already exists.',
  projectNotFound: 'The project was not found.',
  pickTwoProjects: 'Pick two different projects.',
  sessionNotFound: 'The session was not found.',
  sessionOtherProject: 'The session belongs to another project.',
  sessionTrashed: 'That session was moved to the trash. Restore it before saving it.',
  patchMalformed: 'The session patch is malformed.',
  patchIdVersion: 'The patch cannot change the id or the version.',
  trashItemNotFound: 'The trash item was not found.',
  projectIdExists: 'A project with that id already exists.',
  sessionExists: 'That session already exists.',
  notProjectOrSession: 'This item is neither a project nor a session.',
  libraryChangedRestore:
    'The library changed while the restore was prepared. Nothing was overwritten.',
  backupDuplicateIds: 'The backup contains duplicate ids.',
  libraryBusy: 'The local library is busy. Retry the write.',
  copyVerifyFailed: 'The copy did not pass verification.',
  projectCorrupt: 'The saved project is damaged and was not rewritten.',
  recordCorrupt: 'A saved record is damaged and was not rewritten.',
  receiptsInvalid: 'The patch receipts are not valid.',
  receiptMalformed: 'A patch receipt is malformed.',
  receiptNoRequestId: 'A patch receipt has no requestId.',
  receiptNeedsTarget: 'A receipt needs a resultId or an elementId.',
  sessionChangedElsewhere:
    'The session changed in another tab or by an agent. Refresh before saving; nothing was overwritten.',
  cozyLibraryUnavailable: "Cozy's library is not available.",
  chatNotFound: 'The chat was not found.',
  savedPromptNotFound: 'The saved prompt was not found.',
  sessionImageGone: "The session has no attached image, or it is no longer in Cozy's library.",
  /** A payload the validators reject; `detail` names the field. Developer-facing, not translated. */
  payload: '{detail}',
} as const;

export type LibraryErrorReason = keyof typeof LIBRARY_MESSAGES;
export type LibraryErrorParams = Readonly<Record<string, string | number>>;

export class LibraryError extends Error {
  constructor(
    readonly code: LibraryErrorCode,
    readonly reason: LibraryErrorReason,
    readonly params: LibraryErrorParams = {},
  ) {
    super(
      LIBRARY_MESSAGES[reason].replace(/\{(\w+)\}/g, (match, name: string) =>
        name in params ? String(params[name]) : match,
      ),
    );
    this.name = 'LibraryError';
  }
}

export const libraryHttpStatus = (error: LibraryError): number => {
  if (error.code === 'conflict') return 409;
  if (error.code === 'too_large') return 413;
  if (error.code === 'not_found') return 404;
  if (error.code === 'read_only') return 403;
  // Never 408: Chromium resends a request that gets 408 on a reused connection.
  if (error.code === 'cancelled') return 409;
  return 400;
};
