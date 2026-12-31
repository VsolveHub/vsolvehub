import { COLOR_TOKENS, HeaderAction, Textarea, cn } from "@vsolve/mobile-ui";
import { MessageCircle, Send } from "lucide-react-native";
import { Pressable, View } from "react-native";

export function ChatAction({ onPress, waiting }: { onPress: () => void; waiting: number }) {
  return (
    <HeaderAction label={waiting ? `Open chat with professional, ${waiting} awaiting reply` : "Open chat with professional"} onPress={onPress}>
      <MessageCircle size={22} color={COLOR_TOKENS.text} />
      {waiting > 0 ? <View className="absolute right-2 top-2 size-2.5 rounded-full bg-action" /> : null}
    </HeaderAction>
  );
}

export function ChatComposer({ draft, onChange, disabled, bottom, onSend, placeholder }: {
  draft: string;
  onChange: (value: string) => void;
  disabled: boolean;
  bottom: number;
  onSend: () => void;
  placeholder: string;
}) {
  const blocked = disabled || draft.trim() === "";
  return (
    <View className="flex-row items-end gap-2 border-t border-line bg-surface px-3 pt-2" style={{ paddingBottom: Math.max(8, bottom) }}>
      <View className="min-w-0 flex-1">
        <Textarea
          rows={1}
          value={draft}
          onChangeText={onChange}
          maxLength={2000}
          accessibilityLabel={placeholder}
          placeholder={placeholder}
          editable={!disabled}
          className="min-h-11 max-h-24 rounded-[22px] border border-line bg-canvas px-4 py-2.5 text-sm text-text"
        />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Send message"
        accessibilityState={{ disabled: blocked }}
        disabled={blocked}
        onPress={onSend}
        className={cn("size-11 items-center justify-center rounded-full bg-action", blocked && "opacity-40")}
      >
        <Send color={COLOR_TOKENS.text} size={19} />
      </Pressable>
    </View>
  );
}
