import React from "react";
import Svg, { Circle, Line, Path, Polyline, Rect } from "react-native-svg";

interface IconProps {
  size?: number;
  color?: string;
}

export function RadarIcon({ size = 20, color = "#F3F6FC" }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={9} stroke={color} strokeWidth={1.75} />
      <Circle cx={12} cy={12} r={5} stroke={color} strokeWidth={1.5} opacity={0.7} />
      <Path d="M12 12L18.4 5.6" stroke={color} strokeWidth={1.75} strokeLinecap="round" />
      <Circle cx={12} cy={12} r={1.5} fill={color} />
    </Svg>
  );
}

export function ScanIcon({ size = 20, color = "#F3F6FC" }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8" stroke={color} strokeWidth={1.75} strokeLinecap="round" />
      <Path d="M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8" stroke={color} strokeWidth={1.75} strokeLinecap="round" />
      <Path d="M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16" stroke={color} strokeWidth={1.75} strokeLinecap="round" />
      <Path d="M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" stroke={color} strokeWidth={1.75} strokeLinecap="round" />
      <Line x1={7} y1={12} x2={17} y2={12} stroke={color} strokeWidth={1.75} strokeLinecap="round" />
    </Svg>
  );
}

export function TerminalIcon({ size = 20, color = "#F3F6FC" }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={3} y={4} width={18} height={16} rx={2.5} stroke={color} strokeWidth={1.75} />
      <Polyline points="7 15 10.5 11.5 13.5 13.5 17.5 8.5" stroke={color} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function WalletIcon({ size = 20, color = "#F3F6FC" }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={3} y={6} width={18} height={13} rx={2.5} stroke={color} strokeWidth={1.75} />
      <Path d="M16 12.5h5" stroke={color} strokeWidth={1.75} strokeLinecap="round" />
      <Circle cx={16} cy={12.5} r={1.2} fill={color} />
    </Svg>
  );
}

export function ShieldIcon({ size = 16, color = "#14F195" }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 3L5 6v5.8c0 4.5 3 8.5 7 9.7 4-1.2 7-5.2 7-9.7V6l-7-3z"
        stroke={color}
        strokeWidth={1.75}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function AlertIcon({ size = 16, color = "#F43F5E" }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 4L3.5 19h17L12 4z"
        stroke={color}
        strokeWidth={1.75}
        strokeLinejoin="round"
      />
      <Line x1={12} y1={10} x2={12} y2={14} stroke={color} strokeWidth={1.75} strokeLinecap="round" />
      <Circle cx={12} cy={16.5} r={0.9} fill={color} />
    </Svg>
  );
}

export function SearchIcon({ size = 16, color = "#9AA5B8" }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={11} cy={11} r={6.5} stroke={color} strokeWidth={1.75} />
      <Line x1={16} y1={16} x2={20.5} y2={20.5} stroke={color} strokeWidth={1.75} strokeLinecap="round" />
    </Svg>
  );
}

export function SwapIcon({ size = 18, color = "#0B0D12" }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M7 7h11l-3-3" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M17 17H6l3 3" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function BookmarkIcon({
  size = 18,
  color = "#F3F6FC",
  filled = false
}: IconProps & { filled?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? color : "none"}>
      <Path
        d="M6 4h12v16l-6-4-6 4V4z"
        stroke={color}
        strokeWidth={1.75}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function RefreshIcon({ size = 16, color = "#9AA5B8" }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L19.5 9"
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Polyline points="19.5 4.5 19.5 9 15 9" stroke={color} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function ExternalLinkIcon({ size = 12, color = "#9AA5B8" }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M14 5h5v5"
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M10 14L19 5"
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M19 14v4a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 18V7.5A1.5 1.5 0 0 1 6.5 6H10"
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
