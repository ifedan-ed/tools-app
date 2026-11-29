// Saved chats grouped by recency, the way Open WebUI and ChatGPT list them:
// Pinned first, then Today, Yesterday, Previous 3 days, Previous 7 days,
// Previous 30 days, then one group per calendar month. Shared by the
// website's chat list and the phone app's chats drawer (copied into the app
// by mobile/scripts/sync-shared.js), so the two can never group a chat
// differently. The logic is clinicalAssistant.js's own, moved here unchanged;
// the one addition is `isPinned`, so each caller says how it knows a pin.
// Self-contained: no imports.

export var SAVED_CHAT_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function savedChatGroup(value, now) {
  var when = new Date(value);
  if (!value || isNaN(when.getTime())) return { key: 'undated', label: 'Undated', order: 900 };
  var days = Math.floor((startOfDay(now) - startOfDay(when)) / 86400000);
  if (days <= 0) return { key: 'today', label: 'Today', order: 0 };
  if (days === 1) return { key: 'yesterday', label: 'Yesterday', order: 1 };
  if (days <= 3) return { key: 'd3', label: 'Previous 3 days', order: 2 };
  if (days <= 7) return { key: 'd7', label: 'Previous 7 days', order: 3 };
  if (days <= 30) return { key: 'd30', label: 'Previous 30 days', order: 4 };
  // Older than a month: by calendar month, with the year once it is not this one.
  var label = SAVED_CHAT_MONTHS[when.getMonth()] +
    (when.getFullYear() === now.getFullYear() ? '' : ' ' + when.getFullYear());
  return {
    key: 'm' + when.getFullYear() + '-' + when.getMonth(),
    label: label,
    // Newer months first, always after the relative groups.
    order: 100 + (9999 - when.getFullYear()) * 12 + (11 - when.getMonth())
  };
}

// `isPinned(chat)` says whether a chat goes in Pinned: by default the chat's
// own `pinned` flag, as the server's chat list sends it.
export function groupSavedChats(chats, now, isPinned = function (chat) { return !!chat.pinned; }) {
  var groups = [];
  var byKey = {};
  chats.forEach(function (chat) {
    var group = isPinned(chat)
      ? { key: 'pinned', label: 'Pinned', order: -1 }
      : savedChatGroup(chat.updated_at || chat.created_at, now);
    if (!byKey[group.key]) {
      byKey[group.key] = { key: group.key, label: group.label, order: group.order, chats: [] };
      groups.push(byKey[group.key]);
    }
    byKey[group.key].chats.push(chat);
  });
  return groups.sort(function (a, b) { return a.order - b.order; });
}
