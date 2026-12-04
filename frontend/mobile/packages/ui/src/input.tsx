// Ported from frontend/packages/ui/src/input.tsx
import type { Ref } from "react";
import { Platform, TextInput, type TextInputProps, type TextStyle } from "react-native";

import { cn } from "./cn";
import { controlChrome, useFieldContext } from "./field";
import { useTranslator } from "./i18n";
import { useMaxFontScale } from "./text";

const baseInputStyle: TextStyle = {
  fontFamily: "PlusJakartaSans_500Medium",
};

export interface InputProps extends Omit<TextInputProps, "id"> {
  id?: string;
  className?: string;
  ref?: any;
}

export function Input({
  className,
  id,
  ref,
  style,
  maxFontSizeMultiplier,
  placeholder,
  ...props
}: InputProps) {
  const cap = useMaxFontScale();
  const field = useFieldContext();
  const translate = useTranslator().translateText;
  const labelId = field ? `${field.controlId}-label` : undefined;
  return (
    <TextInput
      ref={ref}
      nativeID={id ?? field?.controlId}
      accessibilityLabelledBy={labelId ?? props.accessibilityLabelledBy}
      aria-labelledby={labelId}
      aria-describedby={field?.errorId ?? field?.descriptionId}
      aria-invalid={field?.invalid || undefined}
      style={[baseInputStyle, style]}
      className={cn(controlChrome, "py-2.5 text-base text-text", field?.invalid && "border-danger-text bg-danger-surface", className)}
      placeholderTextColor="#756c5e"
      maxFontSizeMultiplier={maxFontSizeMultiplier ?? cap}
      placeholder={placeholder && translate ? (translate(placeholder) ?? placeholder) : placeholder}
      {...props}
    />
  );
}

export interface TextareaProps extends InputProps {
  rows?: number;
}

export function Textarea({
  className,
  id,
  rows = 4,
  style,
  maxFontSizeMultiplier,
  ...props
}: TextareaProps) {
  const cap = useMaxFontScale();
  const field = useFieldContext();
  const labelId = field ? `${field.controlId}-label` : undefined;
  return (
    <TextInput
      nativeID={id ?? field?.controlId}
      accessibilityLabelledBy={labelId ?? props.accessibilityLabelledBy}
      aria-labelledby={labelId}
      aria-describedby={field?.errorId ?? field?.descriptionId}
      multiline
      numberOfLines={rows}
      textAlignVertical="top"
      style={[baseInputStyle, style]}
      className={cn(controlChrome, "py-2.5 text-base text-text", field?.invalid && "border-danger-text bg-danger-surface", className)}
      placeholderTextColor="#756c5e"
      maxFontSizeMultiplier={maxFontSizeMultiplier ?? cap}
      {...props}
    />
  );
}
