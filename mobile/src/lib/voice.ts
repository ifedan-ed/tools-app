// How the app records speech, for the scribe and for dictating a question.
import { Platform } from "react-native";
import { AudioQuality, IOSOutputFormat, type RecordingOptions } from "expo-audio";

// Speech, not music: mono AAC at 64 kbit/s is about 29 MB an hour.
export const VOICE: RecordingOptions = {
  extension: ".m4a",
  sampleRate: 44100,
  numberOfChannels: 1,
  bitRate: 64000,
  isMeteringEnabled: true,
  android: { outputFormat: "mpeg4", audioEncoder: "aac" },
  ios: { outputFormat: IOSOutputFormat.MPEG4AAC, audioQuality: AudioQuality.HIGH, linearPCMBitDepth: 16, linearPCMIsBigEndian: false, linearPCMIsFloat: false },
  web: { mimeType: "audio/webm", bitsPerSecond: 64000 },
};

// Scribe's recordings (the app-wide recorder, components/RecorderProvider.tsx),
// and the dictations that survive a kill too (a form's Dictate and Listen in,
// My Notes' dictation: lib/useDictation.ts `survives`):
// the same sound — mono AAC at 64 kbit/s — written as ADTS, a stream of
// frames of about 23 ms that each stand on their own. An .m4a (VOICE) writes
// its index only at Stop, so one cut off by the app being swiped away,
// killed or crashing, or by the phone restarting, can't be read at all; an
// ADTS file is whole up to its last frame, and the app sends it at its next
// launch (lib/liveRecording.ts). So a kill loses only the moment not yet
// written to the phone.
//  - iPhone: AVAudioRecorder takes the file type from the ending, so ".aac"
//    is ADTS (the codec is VOICE's own).
//  - Android: told outright (aac_adts).
//  - Both: kept in the app's documents folder, which the system never clears
//    ("Documents/ExpoAudio" on an iPhone, "files/Audio" on Android), not the
//    cache, so the recording is still there after a restart. Only these
//    recorders write there; the quick microphones (the Assistant's spoken
//    question and Voice conversation, Refine's instructions) keep VOICE and
//    the cache, and a kill still loses theirs.
// The speech service takes no ADTS: the server copies the frames into an
// .m4a before transcribing or keeping the recording (src/utils/audioParts.js
// repackAdts). Should a phone refuse this format, the recorder records VOICE
// as before (prepareToSurvive, below), and a kill would lose that recording.
export const SCRIBE_VOICE: RecordingOptions = {
  ...VOICE,
  extension: ".aac",
  directory: "document",
  android: { outputFormat: "aac_adts", audioEncoder: "aac" },
  ios: { ...VOICE.ios },
};

/** Prepares a recorder for a recording that survives a kill (Scribe's, and the dictations that do;
 * lib/liveRecording.ts notes it). On a phone: SCRIBE_VOICE, true. A phone that refuses it records
 * VOICE as before — named outright: on an iPhone a failed prepare can leave the recorder it made
 * behind, unprepared — and a kill would lose that one: false, logged as "<who> recording format was
 * refused". The web build prepares as it always did, with no options: false. */
export async function prepareToSurvive(recorder: { prepareToRecordAsync(options?: Partial<RecordingOptions>): Promise<void> }, who: string): Promise<boolean> {
  if (Platform.OS === "web") { await recorder.prepareToRecordAsync(); return false; }
  try {
    await recorder.prepareToRecordAsync(SCRIBE_VOICE);
    return true;
  } catch (e) {
    console.warn(`${who} recording format was refused; recording as .m4a`, e);
    await recorder.prepareToRecordAsync(VOICE);
    return false;
  }
}
