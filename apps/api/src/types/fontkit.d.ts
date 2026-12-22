declare module 'fontkit' {
  export interface FontPosition {
    xAdvance: number;
    xOffset: number;
    yOffset: number;
  }

  export interface FontGlyph {
    path: { toSVG(): string };
  }

  export interface FontRun {
    glyphs: FontGlyph[];
    positions: FontPosition[];
  }

  export interface FontFace {
    unitsPerEm: number;
    layout(text: string): FontRun;
  }

  const fontkit: { create(data: Buffer): FontFace };
  export default fontkit;
}
