import React from 'react';
import { VL_ASSISTANT_LOGO_DATA_URL } from '../assets/vlAssistantLogo';

export type VLAssistantVisualState = 'idle' | 'listening' | 'thinking' | 'speaking';

const WAVE_HEIGHTS: Record<VLAssistantVisualState, number[]> = {
  idle: [14, 22, 34, 48, 62, 74, 62, 48, 34, 22, 14],
  listening: [20, 34, 52, 74, 94, 100, 94, 74, 52, 34, 20],
  thinking: [18, 28, 42, 58, 74, 82, 74, 58, 42, 28, 18],
  speaking: [16, 32, 54, 82, 66, 100, 66, 82, 54, 32, 16],
};

const WAVE_COLORS = [
  '#168BFF', '#258DFF', '#3D80FF', '#5B70FF', '#7862F8',
  '#9655EE', '#B34BDE', '#D340BD', '#E53C91', '#F04470', '#FF4A58',
];

export const VLAssistantLogo: React.FC<{
  state?: VLAssistantVisualState;
  className?: string;
}> = ({ state = 'idle', className = '' }) => (
  <span
    className={'vl-assistant-logo relative inline-flex items-center justify-center overflow-visible ' + className}
    data-assistant-state={state}
    aria-label="Trợ lý AI Vĩ Lương"
  >
    <img
      src={VL_ASSISTANT_LOGO_DATA_URL}
      alt="Logo Vĩ Lương BUSINESS"
      draggable={false}
      className="vl-assistant-logo-image"
    />

    <svg
      className="vl-assistant-electric"
      viewBox="0 0 100 100"
      role="presentation"
      aria-hidden="true"
    >
      <path className="vl-electric-arc vl-electric-blue" d="M48 4 C29 5 12 21 9 40 C6 56 12 70 24 79" />
      <path className="vl-electric-arc vl-electric-red" d="M52 4 C71 5 88 21 91 40 C94 56 88 70 76 79" />
      <path className="vl-electric-highlight vl-electric-blue" d="M43 9 C27 12 16 26 14 42 C13 52 17 61 23 68" />
      <path className="vl-electric-highlight vl-electric-red" d="M57 9 C73 12 84 26 86 42 C87 52 83 61 77 68" />
      <path className="vl-electric-branch vl-electric-blue" d="M14 27 L19 24 L17 32 L23 29 L21 38 L28 34 M10 52 L15 49 L13 57 L20 55" />
      <path className="vl-electric-branch vl-electric-red" d="M86 27 L81 24 L83 32 L77 29 L79 38 L72 34 M90 52 L85 49 L87 57 L80 55" />
      <circle className="vl-electric-spark vl-electric-blue" cx="10" cy="42" r="1.4" />
      <circle className="vl-electric-spark vl-electric-blue" cx="23" cy="77" r="1.1" />
      <circle className="vl-electric-spark vl-electric-red" cx="90" cy="42" r="1.4" />
      <circle className="vl-electric-spark vl-electric-red" cx="77" cy="77" r="1.1" />
    </svg>

    <span className="vl-assistant-wave" aria-hidden="true">
      {WAVE_HEIGHTS[state].map((height, index) => (
        <span
          key={index}
          className="vl-assistant-wave-bar"
          style={{
            height: height + '%',
            backgroundColor: WAVE_COLORS[index],
            animationDelay: (index * 55) + 'ms',
          }}
        />
      ))}
    </span>
  </span>
);
