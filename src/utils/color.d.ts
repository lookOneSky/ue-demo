export type ColorTuple = [number, number, number, number]

export interface ColorObject {
  r: number
  g: number
  b: number
  a: number
}

export type ColorValue = ColorTuple | readonly number[] | ColorObject | { r: number; g: number; b: number; a?: number } | string
export type ColorFormat = 'tuple' | 'object' | 'css'

export declare const DEFAULT_PREDEFINE_COLORS: readonly string[]

export declare function parseColor(value: ColorValue | null | undefined): ColorObject | null
export declare function inferColorFormat(value: ColorValue | null | undefined, explicitFormat?: ColorFormat): ColorFormat
export declare function toColorTuple(value: ColorValue | null | undefined, fallback?: ColorTuple): ColorTuple
export declare function toColorObject(value: ColorValue | null | undefined, fallback?: ColorObject): ColorObject
export declare function toCssRgba(value: ColorValue | null | undefined, showAlpha?: boolean): string
export declare function formatColorLabel(value: ColorValue | null | undefined, showAlpha?: boolean): string
export declare function formatColorValue(
  value: ColorValue | null | undefined,
  format: 'tuple',
  showAlpha?: boolean,
): ColorTuple | null
export declare function formatColorValue(
  value: ColorValue | null | undefined,
  format: 'object',
  showAlpha?: boolean,
): ColorObject | null
export declare function formatColorValue(
  value: ColorValue | null | undefined,
  format: 'css',
  showAlpha?: boolean,
): string | null
export declare function formatColorValue(
  value: ColorValue | null | undefined,
  format: ColorFormat,
  showAlpha?: boolean,
): ColorTuple | ColorObject | string | null
