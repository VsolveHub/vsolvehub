import { Children, type ReactNode } from "react";
import { View } from "react-native";

/**
 * The website's `grid grid-cols-N gap-*`, which React Native has no CSS grid for.
 *
 * Children are laid out in rows of `columns` equal-width cells; a short last row is padded with
 * empty cells so its tiles keep the same width as the rows above, exactly as a CSS grid does.
 */
export function GridRows({
  columns,
  gapClassName = "gap-2.5",
  children,
}: {
  columns: number;
  /** The web class's gap, applied between rows and between cells. */
  gapClassName?: string;
  children: ReactNode;
}) {
  const cells = Children.toArray(children);
  const rows: ReactNode[][] = [];
  for (let index = 0; index < cells.length; index += columns) {
    rows.push(cells.slice(index, index + columns));
  }

  return (
    <View className={gapClassName}>
      {rows.map((row, rowIndex) => (
        <View key={rowIndex} className={`flex-row ${gapClassName}`}>
          {row.map((cell, cellIndex) => (
            <View key={cellIndex} className="min-w-0 flex-1">
              {cell}
            </View>
          ))}
          {Array.from({ length: columns - row.length }, (_, fillerIndex) => (
            <View key={`filler-${fillerIndex}`} className="flex-1" />
          ))}
        </View>
      ))}
    </View>
  );
}
