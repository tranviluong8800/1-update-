import React from 'react';
import { VL_ASSISTANT_LOGO_DATA_URL } from '../assets/vlAssistantLogo';

export type VLAssistantVisualState = 'idle' | 'listening' | 'thinking' | 'speaking';

export const VLAssistantLogo: React.FC<{ state?: VLAssistantVisualState; className?: string }> = ({ state = 'idle', className = '' }) => (
  <span className={'vl-assistant-logo relative inline-flex items-center justify-center overflow-visible ' + className} data-assistant-state={state} aria-label="Trợ lý AI Vĩ Lương">
    <span className="absolute -inset-[12%] rounded-full border-2 border-blue-500/75 animate-[spin_7s_linear_infinite]" />
    <span className="absolute -inset-[17%] rounded-full border-2 border-rose-500/65 border-l-transparent border-t-transparent animate-[spin_5s_linear_infinite_reverse]" />
    <img src={VL_ASSISTANT_LOGO_DATA_URL} alt="Logo VL Trợ lý AI" draggable={false} className="relative z-10 h-full w-full object-contain animate-[pulse_3.4s_ease-in-out_infinite]" />
  </span>
);
