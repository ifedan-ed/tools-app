// Old saved chats whose messages were clipped at 12,000 characters before
// version 2 of the saved-chat payload. A clipped answer is shown from the
// retained lastAnswer when that exactly extends it, with a notice saying
// what happened. Shared by the website and the phone app (copied into the
// app by mobile/scripts/sync-shared.js), in the website's own words. The
// logic is clinicalAssistant.js's own, moved here unchanged.
// Self-contained: no imports.

// The retained full answer (at most 30,000 characters, one line, starting
// with the clipped text) is shown in place of the clip.
export function isRetainedLegacyAnswer(content, retained) {
  return typeof retained === 'string' && retained.length > content.length && retained.length <= 30000 &&
    !/[\r\n]/.test(retained) && retained.startsWith(content);
}

export function savedMessagePresentation(message) {
  if (!message.legacyClipped) return { answer: message.content, notice: '' };
  return {
    answer: message.retainedAnswer || message.content,
    notice: message.retainedAnswer ?
      'Showing the retained lastAnswer that exactly extends this legacy clipped message; the stored transcript is unchanged.' +
        (message.retainedAnswer.length === 30000 ? ' That retained answer may also have been clipped at 30,000 characters; absent content cannot be recovered.' : '') :
      'This legacy message may have been clipped at 12,000 characters. Missing content cannot be recovered from the saved text.'
  };
}
