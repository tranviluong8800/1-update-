import React, { forwardRef, useEffect, useRef } from 'react';
import type { HTMLAttributes, ReactNode } from 'react';
import {
  nativeSetImmersiveVideoMode,
  nativeSetVideoOrientation,
  nativeSetVideoScreenBrightness,
} from '../utils/capacitorBridge';

type VideoPlayerSurfaceProps = HTMLAttributes<HTMLElement> & {
  fullscreen: boolean;
  children: ReactNode;
};

/**
 * Owns the video surface's document-level fullscreen lifecycle.
 * The YouTube iframe remains mounted inside this surface, while the music
 * player and its independent audio engine are not touched.
 */
export const VideoPlayerSurface = forwardRef<HTMLElement, VideoPlayerSurfaceProps>(
  ({ fullscreen, children, ...sectionProps }, forwardedRef) => {
    const localRef = useRef<HTMLElement | null>(null);
    const placeholderRef = useRef<Comment | null>(null);
    const previousFullscreenRef = useRef(false);

    const setRef = (node: HTMLElement | null) => {
      localRef.current = node;
      if (typeof forwardedRef === 'function') forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    };

    useEffect(() => {
      const node = localRef.current;
      if (!node || typeof document === 'undefined') return;

      document.documentElement.classList.toggle('vl-video-fullscreen-active', fullscreen);
      document.body.classList.toggle('vl-video-fullscreen-active', fullscreen);

      if (fullscreen) {
        void nativeSetImmersiveVideoMode(true);
        void nativeSetVideoOrientation('landscape');
        if (node.parentNode !== document.body) {
          const placeholder = document.createComment('vl-video-player-home');
          node.parentNode?.insertBefore(placeholder, node);
          placeholderRef.current = placeholder;
          document.body.appendChild(node);
        }
      } else {
        // Do not release another fullscreen owner's Android window state on
        // the initial non-fullscreen mount. Only restore after this surface
        // itself previously entered fullscreen.
        if (previousFullscreenRef.current) {
          void nativeSetImmersiveVideoMode(false);
          void nativeSetVideoOrientation('auto');
          void nativeSetVideoScreenBrightness(-1);
        }
        const placeholder = placeholderRef.current;
        if (placeholder?.parentNode) {
          placeholder.parentNode.insertBefore(node, placeholder);
          placeholder.parentNode.removeChild(placeholder);
        }
        placeholderRef.current = null;
      }
      previousFullscreenRef.current = fullscreen;

      return () => {
        document.documentElement.classList.remove('vl-video-fullscreen-active');
        document.body.classList.remove('vl-video-fullscreen-active');
        // A fullscreen owner can unmount while the screen is being replaced by
        // Native Shell. Always release Android's window/insets/orientation lease
        // from cleanup as well as from the normal fullscreen=false transition.
        if (fullscreen) {
          void nativeSetImmersiveVideoMode(false);
          void nativeSetVideoOrientation('auto');
          void nativeSetVideoScreenBrightness(-1);
          previousFullscreenRef.current = false;
        }
        const placeholder = placeholderRef.current;
        if (placeholder?.parentNode && node.parentNode === document.body) {
          placeholder.parentNode.insertBefore(node, placeholder);
          placeholder.parentNode.removeChild(placeholder);
        }
        placeholderRef.current = null;
      };
    }, [fullscreen]);

    return <section ref={setRef} {...sectionProps}>{children}</section>;
  }
);

VideoPlayerSurface.displayName = 'VideoPlayerSurface';
