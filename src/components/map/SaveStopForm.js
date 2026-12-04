import {
  Modal,
  KeyboardAvoidingView,
  Platform,
  View,
  ScrollView,
  Text,
  Pressable,
  TextInput,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@react-native-vector-icons/ionicons";
import { useAppTheme } from "../../theme";
import createStyles from "../../styles/mapStyles";

// popup to save or edit a bus stop
export default function SaveStopForm({
  formStop,
  editingId,
  customName,
  setCustomName,
  description,
  setDescription,
  saving,
  onClose,
  onSave,
}) {
  const palette = useAppTheme();
  const styles = createStyles(palette);
  const tint = palette.tint;
  const dark = palette.dark;

  // text for the save button in the form
  let saveButtonText = "Save changes";
  if (saving) {
    saveButtonText = "Saving...";
  } else if (editingId === null) {
    saveButtonText = "Save stop";
  }

  // text shown in the save and edit form
  let formTitle = "Edit saved stop";
  if (editingId === null) {
    formTitle = "Save bus stop";
  }

  let formName = "Bus stop";
  let formRef = "";
  let formRoutes = "Unavailable";
  if (formStop) {
    formRef = formStop.ref;
    if (formStop.name) {
      formName = formStop.name;
    }
    if (formStop.routes) {
      formRoutes = formStop.routes;
    }
  }

  return (
    <Modal
      visible={formStop !== null}
      transparent
      animationType={palette.powerSaving ? "none" : "fade"}
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.modalBackdrop}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={styles.modalCard}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.detailsHeader}>
              <Text style={styles.modalTitle}>{formTitle}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close save form"
                disabled={saving}
                onPress={onClose}
                style={styles.iconButton}
              >
                <Ionicons
                  name="close-outline"
                  size={25}
                  color={palette.muted}
                />
              </Pressable>
            </View>
            <View style={[styles.formStop, { backgroundColor: tint }]}>
              <Text style={styles.favouriteTitle}>
                {formName}
              </Text>
              <Text style={styles.smallText}>
                Stop #{formRef} · Routes: {formRoutes}
              </Text>
            </View>
            <Text style={styles.fieldLabel}>Custom name (optional)</Text>
            <TextInput
              accessibilityLabel="Custom stop name"
              style={styles.input}
              placeholder="e.g. School bus"
              placeholderTextColor={palette.placeholder}
              keyboardAppearance={palette.powerSaving ? "dark" : "light"}
              value={customName}
              onChangeText={setCustomName}
              maxLength={60}
              editable={!saving}
            />
            <Text style={styles.smallText}>
              Leave blank to use the official stop name.
            </Text>
            <Text style={styles.fieldLabel}>Description (optional)</Text>
            <TextInput
              accessibilityLabel="Stop description"
              style={[styles.input, styles.descriptionInput]}
              placeholder="e.g. My usual bus to SFU"
              placeholderTextColor={palette.placeholder}
              keyboardAppearance={palette.powerSaving ? "dark" : "light"}
              value={description}
              onChangeText={setDescription}
              maxLength={240}
              multiline
              editable={!saving}
            />
            <Text style={styles.smallText}>
              Your saved stops are available in Schedule when choosing a
              boarding stop.
            </Text>
            <Pressable
              accessibilityRole="button"
              disabled={saving}
              onPress={onSave}
              style={[
                styles.primaryButton,
                { backgroundColor: palette.primary },
                saving && styles.dimmed,
              ]}
            >
              {saving && <ActivityIndicator color="white" />}
              <Text style={styles.primaryText}>
                {saveButtonText}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={saving}
              onPress={onClose}
              style={[styles.textButton, styles.cancelButton]}
            >
              <Text style={[styles.linkText, { color: dark }]}>Cancel</Text>
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
