// El tamaño de la ventana del plugin, que saben el sandbox (que la abre y la cambia) y la interfaz (que lo pide).
export interface PanelSize {
  width: number;
  height: number;
}
export const PANEL_SIZE: PanelSize = { width: 440, height: 700 };
/** Al agrandar con el botón de la esquina, sin arrastrar. */
export const PANEL_LARGE: PanelSize = { width: 640, height: 860 };
const PANEL_MIN: PanelSize = { width: 360, height: 400 };

export const fitPanel = ({ width, height }: PanelSize): PanelSize => ({
  width: Math.max(PANEL_MIN.width, Math.round(width)),
  height: Math.max(PANEL_MIN.height, Math.round(height)),
});

/** Lo que cambia la ventana con cada flecha; con Mayús, más. undefined si la tecla no es una flecha. */
export function resizeByKey(size: PanelSize, key: string, big: boolean): PanelSize | undefined {
  const step = big ? 80 : 20;
  switch (key) {
    case 'ArrowRight':
      return fitPanel({ ...size, width: size.width + step });
    case 'ArrowLeft':
      return fitPanel({ ...size, width: size.width - step });
    case 'ArrowDown':
      return fitPanel({ ...size, height: size.height + step });
    case 'ArrowUp':
      return fitPanel({ ...size, height: size.height - step });
  }
  return undefined;
}

/** Pulsado sin arrastrar: agranda la ventana o, si ya se había agrandado, la deja como al abrir. */
export const toggledPanel = (size: PanelSize): PanelSize => (size.width > PANEL_SIZE.width || size.height > PANEL_SIZE.height ? PANEL_SIZE : PANEL_LARGE);
