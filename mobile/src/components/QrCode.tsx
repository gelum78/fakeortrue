import Svg, { Path, Rect } from 'react-native-svg';
import { QR_ROWS } from '../lib/qr';

/** Static QR code drawn with SVG (one path, 4-module quiet zone). */
export function QrCode({ size = 72, color = '#1F1A16', bg = '#FFFFFF' }: { size?: number; color?: string; bg?: string }) {
  const n = QR_ROWS.length;
  const q = 4;
  let d = '';
  QR_ROWS.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (row[x] === '1') d += `M${x + q} ${y + q}h1v1h-1z`;
  });
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${n + 2 * q} ${n + 2 * q}`}>
      <Rect x={0} y={0} width={n + 2 * q} height={n + 2 * q} fill={bg} />
      <Path d={d} fill={color} />
    </Svg>
  );
}
