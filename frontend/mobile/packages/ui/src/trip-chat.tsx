// The chat between a shared trip's driver and passenger, the same in both apps.
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { cn } from "./cn";
import { FluidTextInput } from "./input";
import { SoftType, Text } from "./text";
import { COLOR_TOKENS } from "./tokens";

export interface TripChatMessage {
  id: string;
  mine: boolean;
  body: string;
  /** "3:35 PM". */
  time: string;
  /** "Today" or a date. A new one starts a new day in the thread. */
  day: string;
}

export interface TripChatProps {
  /** The other person. Without a name yet, `fallbackTitle` stands in. */
  name?: string;
  fallbackTitle: string;
  photoUrl?: string | null;
  subtitle?: string;
  badge?: ReactNode;
  back: { label: string; icon: ReactNode; onPress: () => void };
  action: { label: string; icon: ReactNode; onPress: () => void };
  privacy: { icon: ReactNode; text: string };
  notices?: ReactNode;
  messages: readonly TripChatMessage[];
  /** False once the trip is over: the thread is read-only. */
  open: boolean;
  closedText: string;
  quickReplies: readonly { value: string; label: string }[];
  quickLabel: string;
  /** How the reader's own messages are read out. */
  youLabel?: string;
  inputLabel: string;
  placeholder: string;
  send: { label: string; icon: (color: string) => ReactNode; busy: boolean; run: (body: string, sent: () => void) => void };
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join("");

function HeaderIcon({ label, icon, onPress }: TripChatProps["back"]) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      className="size-11 items-center justify-center rounded-full active:opacity-60"
    >
      {icon}
    </Pressable>
  );
}

export function TripChat(props: TripChatProps) {
  const { name, messages, send } = props;
  const insets = useSafeAreaInsets();
  const [text, setText] = useState("");
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const words = text.trim();
  const ready = Boolean(words) && !send.busy;

  useEffect(() => {
    scroll.current?.scrollToEnd({ animated: false });
  }, [messages.length]);

  const post = (body: string, sent: () => void) => {
    if (body.trim() && !send.busy) send.run(body.trim(), sent);
  };

  return (
    <SoftType>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} className="flex-1 bg-canvas">
        <View style={{ paddingTop: insets.top }} className="border-b border-line bg-surface">
          <View className="min-h-14 flex-row items-center gap-2 py-1.5 pl-1 pr-2">
            <HeaderIcon {...props.back} />
            {name ? (
              <View className="size-10 items-center justify-center overflow-hidden rounded-full bg-navy-50">
                <Text className="text-sm font-bold text-navy-700">{initials(name)}</Text>
                {props.photoUrl ? (
                  <Image source={{ uri: props.photoUrl }} className="absolute size-10" accessibilityIgnoresInvertColors />
                ) : null}
              </View>
            ) : null}
            <View className="min-w-0 flex-1">
              <View className="flex-row items-center gap-1">
                <Text accessibilityRole="header" className="shrink text-base font-bold text-text">
                  {name ?? props.fallbackTitle}
                </Text>
                {props.badge}
              </View>
              {props.subtitle ? (
                <Text className="text-xs text-text-muted">
                  {props.subtitle}
                </Text>
              ) : null}
            </View>
            <HeaderIcon {...props.action} />
          </View>
        </View>

        <ScrollView
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="w-full max-w-3xl self-center px-3.5 py-3"
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
        >
          <View className="flex-row items-center gap-1.5 self-center rounded-xl bg-warning-surface px-3 py-1.5">
            {props.privacy.icon}
            <Text className="shrink text-center text-xs text-text-muted">{props.privacy.text}</Text>
          </View>
          {props.notices}
          {messages.map((message, at) => {
            const before = messages[at - 1];
            const newDay = before?.day !== message.day;
            // A run of messages from one person sits close; a change of speaker gets room and a tail.
            const starts = newDay || before?.mine !== message.mine;
            return (
              <View key={message.id}>
                {newDay ? (
                  <View className="mb-1 mt-3.5 self-center rounded-full bg-surface px-3 py-1">
                    <Text className="text-xs font-medium text-text-muted">{message.day}</Text>
                  </View>
                ) : null}
                <View
                  accessible
                  accessibilityLabel={`${message.mine ? (props.youLabel ?? "You") : (name ?? props.fallbackTitle)}, ${message.time}: ${message.body}`}
                  className={cn(
                    "max-w-[80%] flex-row flex-wrap items-end gap-x-2.5 rounded-2xl px-3 py-2",
                    starts ? "mt-2.5" : "mt-[3px]",
                    message.mine ? "self-end bg-navy-700" : "self-start border border-line bg-surface",
                    starts && (message.mine ? "rounded-tr-md" : "rounded-tl-md"),
                  )}
                >
                  <Text className={cn("shrink text-sm leading-[21px]", message.mine ? "text-text-inverse" : "text-text")}>
                    {message.body}
                  </Text>
                  <Text className={cn("ml-auto text-xs", message.mine ? "text-navy-100" : "text-text-muted")}>
                    {message.time}
                  </Text>
                </View>
              </View>
            );
          })}
        </ScrollView>

        <View style={{ paddingBottom: Math.max(10, insets.bottom) }} className="gap-2 px-2.5 pt-1.5">
          {!props.open ? (
            <Text className="py-2 text-center text-sm text-text-muted">{props.closedText}</Text>
          ) : (
            <>
              <ScrollView
                horizontal
                accessibilityLabel={props.quickLabel}
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerClassName="gap-2"
              >
                {props.quickReplies.map((reply) => (
                  <Pressable
                    key={reply.value}
                    accessibilityRole="button"
                    onPress={() => post(reply.value, () => {})}
                    className="min-h-touch justify-center rounded-full border border-line bg-surface px-3.5 active:opacity-70"
                  >
                    <Text className="text-sm font-medium text-navy-700">{reply.label}</Text>
                  </Pressable>
                ))}
              </ScrollView>
              <View className="flex-row items-center gap-2">
                <FluidTextInput
                  accessibilityLabel={props.inputLabel}
                  value={text}
                  onChangeText={setText}
                  placeholder={props.placeholder}
                  placeholderTextColor={COLOR_TOKENS.textMuted}
                  maxLength={500}
                  className="min-h-touch flex-1 rounded-full border border-line bg-surface px-4 text-base text-text"
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={send.label}
                  accessibilityState={{ disabled: !ready }}
                  disabled={!ready}
                  onPress={() => post(text, () => setText(""))}
                  className={cn("size-11 items-center justify-center rounded-full", ready ? "bg-action" : "bg-line")}
                >
                  {send.icon(ready ? COLOR_TOKENS.actionText : COLOR_TOKENS.textMuted)}
                </Pressable>
              </View>
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </SoftType>
  );
}
