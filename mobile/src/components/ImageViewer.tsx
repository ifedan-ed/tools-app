// A picture full-screen: a photo attached to a question, or a generated
// image, which also has Share — the share sheet, where Save Image puts it in
// Photos (the website's own preview offers it as Download). Tapping the
// picture closes it, and so does × at the top right ("Close photo" for a
// photo). A figure an answer drew (a PNG the server rendered, no job to
// share) zooms: pinch, or double-tap, and a single tap at 1x closes it
// (ZoomableImage).
//
// Every picture also has + beside ×: it opens the picture on a full-screen
// stage, edge to edge, that zooms further (to 8x) and that a stray tap does
// not close, for a figure's small print or a photo's detail. Its × (or the
// back button) goes back to the picture as it was. There is no larger file
// to fetch for it: a figure's PNG and a photo are already full size, so the
// stage shows the same picture, already loaded.
import { useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { downloadAndShareImage } from "@/lib/imageShare";
import { gutter } from "@/lib/theme";
import { Icon } from "./Icon";
import { Button, ToastHost, useToast } from "./ui";
import { ZoomableImage } from "./ZoomableImage";
import { STAGE_MAX_SCALE } from "@/lib/zoom";

/** A photo (a data URI, nothing to authenticate) or a generated image (the server's own URL, with this phone's session, and the job it came from). */
export type ViewedImage = {
  uri: string; headers?: Record<string, string>; jobId?: string;
  /** Pinch and double-tap zoom (a figure). */
  zoom?: boolean;
  /** What a screen reader says the picture is (a figure's alt text). */
  label?: string;
  /** What × is called for this picture ("Close figure"). */
  closeLabel?: string;
};

export function ImageViewer({ image, onClose, onDismiss, closeLabel }: {
  image: ViewedImage | null; onClose: () => void;
  /** It has gone, after closing (an iPhone and the browser build; Android has no such moment). */
  onDismiss?: () => void;
  /** What × is called (default: "Close photo" for a photo, "Close generated image" for a picture). */
  closeLabel?: string;
}) {
  // Kept here, open or closed: a share still under way when the picture was
  // closed shows as one when it is opened again.
  const [sharing, setSharing] = useState(false);
  // The stage (+). Drawn inside this same Modal rather than a second one: a
  // Modal opened over another misbehaves on iOS (it can fail to show, or
  // leave the first one stuck when both close).
  // Kept as the staged picture's uri, so a new picture (or the same one
  // opened again after closing, which clears it) opens as itself, never already on the stage.
  const [stagedUri, setStagedUri] = useState<string | null>(null);
  const staged = !!image && stagedUri === image.uri;
  const setStaged = (on: boolean) => setStagedUri(on && image ? image.uri : null);
  const close = () => { setStagedUri(null); onClose(); };
  // Android's back button steps back one layer: the stage, then the viewer.
  const back = () => (staged ? setStaged(false) : close());
  const insets = useSafeAreaInsets();
  // Clear of the clock: at the top, or down one side on a folding iPhone.
  const top = { top: insets.top + 8, right: insets.right + 12 };
  const sides = { paddingLeft: insets.left, paddingRight: insets.right };
  return (
    <Modal visible={!!image} transparent animationType="fade" onRequestClose={back} onDismiss={onDismiss}>
      {/* A toast of its own: the app's is drawn under a modal, out of sight. */}
      <ToastHost>
        <View style={[st.viewer, { paddingLeft: insets.left + 12, paddingRight: insets.right + 12 }]} testID="image-viewer">
          {image?.zoom ? (
            <View style={{ flex: 1 }}><ZoomableImage key={image.uri} uri={image.uri} headers={image.headers} label={image.label} onTap={close} /></View>
          ) : (
            <Pressable style={{ flex: 1 }} onPress={close} accessibilityLabel="Close image">
              {image ? <Image source={{ uri: image.uri, headers: image.headers }} style={{ width: "100%", height: "100%" }} contentFit="contain" /> : null}
            </Pressable>
          )}
          {image?.jobId ? <ShareButton jobId={image.jobId} busy={sharing} onBusy={setSharing} /> : null}
          {/* The viewer's own buttons step aside under the stage, so its × is the only one there. */}
          {image && !staged ? (
            <Pressable onPress={() => setStaged(true)} style={[st.x, image.zoom && st.xOver, top, { right: insets.right + 64 }]} hitSlop={6} accessibilityRole="button"
              accessibilityLabel="Zoom in" testID="image-viewer-stage">
              <Icon name="plus" size={22} color="#fff" />
            </Pressable>
          ) : null}
          {staged ? null : (
            <Pressable onPress={close} style={[st.x, image?.zoom && st.xOver, top]} hitSlop={6} accessibilityRole="button"
              accessibilityLabel={closeLabel || image?.closeLabel || (image?.jobId ? "Close generated image" : "Close photo")}>
              <Icon name="x" size={22} color="#fff" />
            </Pressable>
          )}
          {image && staged ? (
            <View style={[st.stage, sides]} testID="image-stage">
              <ZoomableImage key={image.uri} uri={image.uri} headers={image.headers} label={image.label} max={STAGE_MAX_SCALE} testID="stage-image" />
              <Pressable onPress={() => setStaged(false)} style={[st.x, st.xOver, top]} hitSlop={6} accessibilityRole="button" accessibilityLabel="Close">
                <Icon name="x" size={22} color="#fff" />
              </Pressable>
            </View>
          ) : null}
        </View>
      </ToastHost>
    </Modal>
  );
}

function ShareButton({ jobId, busy, onBusy }: { jobId: string; busy: boolean; onBusy: (busy: boolean) => void }) {
  const toast = useToast();
  const share = async () => {
    onBusy(true);
    try {
      await downloadAndShareImage(jobId);
    } catch (e: any) {
      toast(e?.message || "Could not share the image", { error: true });
    } finally {
      onBusy(false);
    }
  };
  return (
    <SafeAreaView edges={{ bottom: "maximum" }} style={st.bar}>
      <Button label="Share" icon="share" busy={busy} onPress={share} />
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  viewer: { flex: 1, backgroundColor: "rgba(11,18,32,0.95)", padding: 12 },
  bar: { paddingHorizontal: gutter, paddingTop: 10, paddingBottom: 14, alignItems: "center" },
  // Over a zoomed figure (often white) × needs a darker disc to be seen.
  xOver: { backgroundColor: "rgba(17,24,39,0.6)" },
  // Edge to edge over the viewer (its padding and the Share bar), darker, so the picture is all there is.
  stage: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: "rgba(0,0,0,0.94)" },
  x: { position: "absolute", right: 12, width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.14)" },
});
