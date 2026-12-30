// Ported from frontend/packages/ui/src/input.tsx
import type { ComponentRef, Ref } from "react";
import { StyleSheet, TextInput, type TextInputProps, type TextStyle } from "react-native";

import { cn } from "./cn";
import { controlChrome, useFieldContext } from "./field";
import { useTranslator } from "./i18n";
import { fluidTextStyle, useFluidOwnSizes, useFluidType, useMaxFontScale, type FluidSize } from "./text";

const baseInputStyle: TextStyle = {
  fontFamily: "PlusJakartaSans_500Medium",
};

/**
 * A field's size under a FluidType: the font size only, as a line height moves the text of a
 * one-line field off its middle on iOS.
 */
function fluidFieldStyle(
  className: string,
  style: TextInputProps["style"],
  size: FluidSize | null,
  ownSizes: boolean,
): TextStyle | null {
  const fluid = fluidTextStyle(className, StyleSheet.flatten(style), size, ownSizes);
  return fluid ? { fontSize: fluid.fontSize } : null;
}

/**
 * The font size a screen's own TextInput shows under the FluidType in force, from its `text-*`
 * class: put it last in the field's style, so the field follows the screen as a kit Input does.
 * Null outside a FluidType, with no size class, or where the style sets a size.
 */
export function useFluidFieldStyle(className: string | undefined, style?: TextInputProps["style"]): TextStyle | null {
  return fluidFieldStyle(className ?? "", style, useFluidType(), useFluidOwnSizes());
}

/**
 * React Native's TextInput, for a screen's own field with its own look: the kit adds nothing but
 * the font size the FluidType in force gives its `text-*` class, as an Input gets it.
 */
export function FluidTextInput({
  className,
  style,
  ref,
  ...props
}: TextInputProps & { className?: string; ref?: Ref<ComponentRef<typeof TextInput>> }) {
  const fluid = useFluidFieldStyle(className, style);
  return <TextInput ref={ref} className={className} style={fluid ? [style, fluid] : style} {...props} />;
}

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
  const fluidSize = useFluidType();
  const ownSizes = useFluidOwnSizes();
  const field = useFieldContext();
  const translate = useTranslator().translateText;
  const labelId = field ? `${field.controlId}-label` : undefined;
  const classes = cn(controlChrome, "py-2.5 text-base text-text", field?.invalid && "border-danger-text bg-danger-surface", className);
  return (
    <TextInput
      ref={ref}
      nativeID={id ?? field?.controlId}
      accessibilityLabelledBy={labelId ?? props.accessibilityLabelledBy}
      aria-labelledby={labelId}
      aria-describedby={field?.errorId ?? field?.descriptionId}
      aria-invalid={field?.invalid || undefined}
      style={[baseInputStyle, style, fluidFieldStyle(classes, style, fluidSize, ownSizes)]}
      className={classes}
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
  const fluidSize = useFluidType();
  const ownSizes = useFluidOwnSizes();
  const field = useFieldContext();
  const labelId = field ? `${field.controlId}-label` : undefined;
  const classes = cn(controlChrome, "py-2.5 text-base text-text", field?.invalid && "border-danger-text bg-danger-surface", className);
  return (
    <TextInput
      nativeID={id ?? field?.controlId}
      accessibilityLabelledBy={labelId ?? props.accessibilityLabelledBy}
      aria-labelledby={labelId}
      aria-describedby={field?.errorId ?? field?.descriptionId}
      multiline
      numberOfLines={rows}
      textAlignVertical="top"
      style={[baseInputStyle, style, fluidFieldStyle(classes, style, fluidSize, ownSizes)]}
      className={classes}
      placeholderTextColor="#756c5e"
      maxFontSizeMultiplier={maxFontSizeMultiplier ?? cap}
      {...props}
    />
  );
}
