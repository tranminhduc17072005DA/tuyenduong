declare module 'fontkit' {
  export interface FontPosition {
    xAdvance: number;
    yAdvance?: number;
    xOffset: number;
    yOffset: number;
  }

  export interface FontGlyph {
    path: { toSVG(): string };
  }

  export interface FontRun {
    glyphs: FontGlyph[];
    positions: FontPosition[];
    advanceWidth?: number;
  }

  export interface FontFace {
    unitsPerEm: number;
    layout(text: string): FontRun;
  }

  const fontkit: { create(data: Buffer): FontFace; openSync(path: string): FontFace };
  export default fontkit;
}
