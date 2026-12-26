import React from 'react';
import { VL_ASSISTANT_LOGO_DATA_URL } from '../assets/vlAssistantLogo';

export type VLAssistantVisualState = 'idle' | 'listening' | 'thinking' | 'speaking';

export const VLAssistantLogo: React.FC<{ state?: VLAssistantVisualState; className?: string }> = ({ state = 'idle', className = '' }) => (
  <span className={'vl-assistant-logo relative inline-flex items-center justify-center overflow-visible ' + className} data-assistant-state={state} aria-label="Trợ lý AI Vĩ Lương">
    <span className="absolute -inset-[12%] rounded-full border-2 border-blue-500/75 animate-[spin_7s_linear_infinite]" />
    <span className="absolute -inset-[17%] rounded-full border-2 border-rose-500/65 border-l-transparent border-t-transparent animate-[spin_5s_linear_infinite_reverse]" />
    <img src={VL_ASSISTANT_LOGO_DATA_URL} alt="Logo VL Trợ lý AI" draggable={false} className="relative z-10 h-full w-full object-contain rounded-full [clip-path:circle(49%)] mix-blend-multiply animate-[pulse_3.4s_ease-in-out_infinite]" />
    <span className="absolute -bottom-[12%] left-1/2 z-20 flex h-[24%] -translate-x-1/2 items-end gap-[2px] pointer-events-none" aria-hidden="true">
      {[0,1,2,3,4,5,6].map((bar) => (
        <span key={bar} className="w-[2px] rounded-full bg-gradient-to-t from-blue-600 via-violet-500 to-rose-500 shadow-[0_0_5px_rgba(59,130,246,.55)] animate-pulse" style={{ height: (state === 'idle' ? [20,35,55,75,55,35,20] : state === 'listening' ? [25,55,85,100,85,55,25] : state === 'thinking' ? [35,35,70,35,70,35,35] : [20,75,45,100,45,75,20])[bar] + '%', animationDelay: (bar * 85) + 'ms' }} />
      ))}
    </span>
  </span>
);
