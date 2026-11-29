// The Assistant on the owner's iPhone (docs/clinical-assistant.md, "The
// keyboard"; the limits table's Starter pills, Opening a chat and The
// keyboard rows). What he reported, and what each check holds:
//  - the keyboard came up by itself and nothing put it away, so he could not
//    leave the Assistant: nothing focuses the box by code, and the keyboard
//    goes down before anything opens over the chat;
//  - "you removed the sample questions": the starters hid once the box held
//    text (a draft kept from before too); they now stay while the chat is
//    empty, and a tap asks the starter without touching what is typed;
//  - the round ↓ sat over the text as soon as a saved chat opened (at its
//    first turn, or at the last chat's scroll position): a chat opens at its
//    end, in a list of its own;
//  - the chats drawer drew Search under the clock and the account row on the
//    home indicator, and a sheet's last row sat on it: each modal has a
//    safe-area provider of its own;
//  - an empty box stayed stacked (two rows) after another chat came on
//    screen from one with a long draft, and two lines tall after Send of a
//    question that wrapped: emptied, it is one line again at once.
// The phone itself is checked by .maestro/chat-keyboard.yaml (screenshots).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const chat = read('mobile/src/components/chat/ChatScreen.tsx');
const empty = read('mobile/src/components/chat/EmptyState.tsx');
const list = read('mobile/src/components/chat/MessageList.tsx');
const drawer = read('mobile/src/components/chat/ChatDrawer.tsx');
const sheet = read('mobile/src/components/Sheet.tsx');
const rich = read('mobile/src/components/chat/RichBlock.tsx');
const composer = read('mobile/src/components/Composer.tsx');
const room = read('mobile/src/components/KeyboardRoom.tsx');

/** The text between two markers of a file, both required. */
function between(src, from, to) {
  const a = src.indexOf(from);
  const b = src.indexOf(to, a + from.length);
  assert.ok(a > -1 && b > a, `${from} … ${to}`);
  return src.slice(a, b);
}

test('the starters stay while the chat is empty, whatever the box holds', () => {
  const props = between(empty, 'export function EmptyState({', '}) {');
  assert.ok(!/typed|photos/.test(props), 'EmptyState is not told what the box holds');
  assert.ok(!/opacity|pointerEvents|accessibilityElementsHidden|no-hide-descendants/.test(empty), 'nothing fades, disables or hides the pills');
  assert.ok(!/STARTER_FADE_MS/.test(empty + chat), 'the fade is gone');
  assert.ok(chat.includes('<EmptyState name={me.data?.name} examples={examples.data} chatKey={open.key} onAsk={askStarter} />'));
});

test('a starter is asked on its own: the text and photos in the box stay there', () => {
  assert.ok(chat.includes('const askStarter = (prompt: string) => submit(prompt, [], undefined, true, false);'));
  const submit = between(chat, 'const submit = (question: string, pics: Attachment[] = [], historyBase?: ChatMessage[], sendPictures = true, fromBox = true): boolean => {', 'const body: AskPayload');
  // The box is emptied only for a question sent from it.
  assert.ok(/if \(fromBox\) \{\s*composer\.current\?\.setText\(""\);\s*setPictures\(\[\]\);\s*\}/.test(submit), 'sent from the box: it is emptied');
  assert.equal((submit.match(/setText\(""\)/g) || []).length, 1);
  assert.equal((submit.match(/setPictures\(\[\]\)/g) || []).length, 1);
  // Offline, a starter's question waits in the box only if the box is empty, and the photos stay.
  const offline = between(submit, 'if (!isOnline()) {', 'return false;');
  assert.ok(offline.includes('if (fromBox || !composer.current?.getText()) composer.current?.setText(q);'));
  assert.ok(offline.includes('if (fromBox) setPictures(pics);'));
});

test('a saved chat opens at its end, in a list of its own', () => {
  const el = between(chat, '<MessageList\n', '/>');
  assert.ok(el.includes('key={open.key}'), 'another chat is a new list: no scroll position carried over');
  assert.ok(list.includes('const opening = useRef(true);'));
  const keep = between(list, 'const keepToEnd = () => {', '\n  };');
  assert.ok(/if \(!opening\.current\) return;/.test(keep));
  assert.ok(/if \(turnStart >= 0\) \{ opening\.current = false; return; \}/.test(keep), 'a question just sent keeps its own scroll (to the top)');
  assert.ok(keep.includes('scroll.current?.scrollToEnd({ animated: false });'), 'at the end at once, not scrolled down in sight');
  assert.ok(keep.includes('if (answering) opening.current = false;'), 'an answer being written is not followed as it grows');
  assert.ok(list.includes('onContentSizeChange={(_w, h) => { at.current.content = h; keepToEnd(); update(); pin(); }}'), 'every height change while opening, before the jump button is worked out');
  assert.ok(list.includes('onScrollBeginDrag={() => { opening.current = false; }}'), 'a drag ends it');
  assert.ok(/if \(at\.current\.height > 0 && at\.current\.content - \(at\.current\.offset \+ at\.current\.height\) > JUMP_AFTER_PT\) opening\.current = false;/.test(list), 'so does any scroll away from the end');
});

test('the drawer and every sheet measure the safe area inside their own modal', () => {
  const modal = between(drawer, '<Modal visible={shown}', '</Modal>');
  assert.ok(/^[^>]*>\s*<SafeAreaProvider>/.test(modal), 'the drawer\'s modal starts with a safe-area provider');
  assert.ok(drawer.includes('<SafeAreaView edges={docked ? ["bottom"] : ["top", "bottom"]} style={{ flex: 1 }}>'), 'which its body keeps clear of, top and bottom');
  const panel = between(sheet, '<Modal visible={open}', '</Modal>');
  assert.ok(/^[^>]*>\s*<SafeAreaProvider>\s*<Room>/.test(panel), 'a sheet\'s modal too');
  assert.ok(panel.includes('edges={{ bottom: "maximum" }}'));
  // With the keyboard up the home indicator is under it: a field still sits 14 pt above the keyboard.
  assert.ok(sheet.includes('return <KeyboardRoom offset={-Math.max(0, insets.bottom - PANEL_BOTTOM)}>{children}</KeyboardRoom>;'));
  assert.ok(sheet.includes('const PANEL_BOTTOM = 14;'));
});

test('the box sits on the keyboard: a plain KeyboardAvoidingView, offset by the status bar on the chat', () => {
  assert.ok(room.includes('<KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={offset}'));
  assert.ok(!/addListener\(["']keyboard/.test(room + chat + list + composer), 'no keyboard measuring of its own');
  assert.ok(chat.includes('<KeyboardRoom offset={insets.top}>'));
});

test('nothing focuses the question box by code', () => {
  assert.ok(!/autoFocus/.test(composer), 'the box has no autoFocus');
  assert.ok(!/focus\s*:/.test(between(composer, 'export type ComposerHandle = {', '};')), 'and no focus handle');
  assert.ok(!/composer\.current\?\.focus|\.focus\(\{|startNew\(\{ focus/.test(chat), 'the chat screen focuses nothing');
});

test('the keyboard goes down before anything opens over the chat', () => {
  // The header's buttons and the edge swipe, the rows' sheets and the viewer.
  for (const line of [
    'onModel={() => { Keyboard.dismiss(); setModelMenu(true); }}',
    'onMore={() => { Keyboard.dismiss(); setChatMenu(true); }}',
    'const openDrawer = () => { Keyboard.dismiss(); setDrawer(true); };',
    'setSheet: (sheet) => { Keyboard.dismiss(); setSheet(sheet); },',
    'setViewing: (image) => { Keyboard.dismiss(); setViewing(image); },',
    'translate: (index) => { Keyboard.dismiss(); setTranslateFor(index); },',
    'questionMenu: (index) => { Keyboard.dismiss(); handlers.current.dismissTip(); setQuestionMenu(index); },',
    // The account row, from the drawer or an iPad's sidebar (Images is retired).
    'onAccount: () => { Keyboard.dismiss(); setDrawer(false); router.navigate("/more"); },',
  ]) assert.ok(chat.includes(line), line);
  // Another chat or a new one on screen.
  assert.ok(/const showChat = [^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*Keyboard\.dismiss\(\);/.test(chat), 'showChat puts it away');
  // A row's menu and its VoiceOver actions (the drawer's search field, or an iPad's box beside the sidebar).
  assert.ok(/const openMenu = \(c: ChatSummary\) => \{\s*Keyboard\.dismiss\(\);/.test(drawer));
  assert.ok(drawer.includes('onLongPress={() => openMenu(c)}'));
  assert.ok(/const runRowAction = \(key: string, c: ChatSummary\) => \{\s*Keyboard\.dismiss\(\);/.test(drawer));
  // A diagram, chart or equation opened full screen.
  assert.ok(rich.includes('onPress={() => { tap(); Keyboard.dismiss(); setFull(true); }}'));
});

test('a chat put on screen with an empty box draws it on one line again', () => {
  const use = between(composer, 'useDraft: (key, opts = {}) => {', '}), []);');
  assert.ok(/setValue\(""\);\s*valueRef\.current = "";\s*setWrapped\(false\);\s*setLines\(1\);/.test(use), 'emptied by useDraft: unstacked, one line');
  assert.ok(/if \(Platform\.OS === "web"\) requestAnimationFrame\(measureWeb\);/.test(between(use, 'loadDraft(key).then', '});')), 'a draft that comes back is measured in the browser build');
});

test('an empty box on a phone is one line tall at once (after Send of a long question too)', () => {
  assert.ok(composer.includes('style={[st.input, stacked && st.inputStacked, webHeight(lines, stacked), !value && Platform.OS !== "web" && st.inputEmpty]}'));
  assert.ok(composer.includes('inputEmpty: { height: 40 },'));
  assert.ok(/input: \{ minHeight: 40,/.test(composer), 'the same as its least height');
});

test('a question just sent keeps its scroll to the top over a keyboard scroll still waiting', () => {
  assert.ok(/pinPending\.current = false;\s*at\.current\.pins\+\+;/.test(list), 'each pin is counted');
  assert.ok(list.includes('setTimeout(() => { if (at.current.pins === pins) scroll.current?.scrollTo({ y: at.current.offset + shrank, animated: false }); }, 80);'), 'the 80 ms scroll for a shrinking view gives way to a pin made meanwhile');
});
