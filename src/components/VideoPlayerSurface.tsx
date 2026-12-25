import React, { forwardRef, useEffect, useRef } from 'react';
import type { HTMLAttributes, ReactNode } from 'react';
import { computeVideoViewportInsets } from '../utils/videoFullscreenViewport';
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

      let viewportFrame: number | null = null;
      let viewportObserver: ResizeObserver | null = null;
      let viewportSyncActive = true;
      const visualViewport = window.visualViewport;
      const orientation = window.screen?.orientation;

      const syncFullscreenViewport = () => {
        const root = document.documentElement;
        const layoutWidth = window.innerWidth || root.clientWidth;
        const layoutHeight = window.innerHeight || root.clientHeight;
        const insets = computeVideoViewportInsets(
          layoutWidth,
          layoutHeight,
          visualViewport
            ? {
                width: visualViewport.width,
                height: visualViewport.height,
                offsetLeft: visualViewport.offsetLeft,
                offsetTop: visualViewport.offsetTop,
              }
            : null,
        );
        node.style.setProperty('--vl-video-viewport-left', `${insets.left}px`);
        node.style.setProperty('--vl-video-viewport-top', `${insets.top}px`);
        node.style.setProperty('--vl-video-viewport-right', `${insets.right}px`);
        node.style.setProperty('--vl-video-viewport-bottom', `${insets.bottom}px`);
        // Force a layout read after Android updates WebView viewport metrics.
        void node.getBoundingClientRect();
      };

      const scheduleViewportSync = () => {
        if (!viewportSyncActive || viewportFrame !== null) return;
        viewportFrame = window.requestAnimationFrame(() => {
          viewportFrame = null;
          syncFullscreenViewport();
        });
      };

      const removeViewportSync = () => {
        viewportSyncActive = false;
        if (viewportFrame !== null) {
          window.cancelAnimationFrame(viewportFrame);
          viewportFrame = null;
        }
        window.removeEventListener('resize', scheduleViewportSync);
        window.removeEventListener('orientationchange', scheduleViewportSync);
        visualViewport?.removeEventListener('resize', scheduleViewportSync);
        visualViewport?.removeEventListener('scroll', scheduleViewportSync);
        orientation?.removeEventListener('change', scheduleViewportSync);
        viewportObserver?.disconnect();
        viewportObserver = null;
        node.style.removeProperty('--vl-video-viewport-left');
        node.style.removeProperty('--vl-video-viewport-top');
        node.style.removeProperty('--vl-video-viewport-right');
        node.style.removeProperty('--vl-video-viewport-bottom');
      };

      document.documentElement.classList.toggle('vl-video-fullscreen-active', fullscreen);
      document.body.classList.toggle('vl-video-fullscreen-active', fullscreen);

      if (fullscreen) {
        window.addEventListener('resize', scheduleViewportSync);
        window.addEventListener('orientationchange', scheduleViewportSync);
        visualViewport?.addEventListener('resize', scheduleViewportSync);
        visualViewport?.addEventListener('scroll', scheduleViewportSync);
        orientation?.addEventListener('change', scheduleViewportSync);
        if (typeof ResizeObserver !== 'undefined') {
          viewportObserver = new ResizeObserver(scheduleViewportSync);
          viewportObserver.observe(document.documentElement);
        }
        if (node.parentNode !== document.body) {
          const placeholder = document.createComment('vl-video-player-home');
          node.parentNode?.insertBefore(placeholder, node);
          placeholderRef.current = placeholder;
          document.body.appendChild(node);
        }
        syncFullscreenViewport();
        scheduleViewportSync();
        // Re-sync after native immersive/orientation requests are acknowledged;
        // resize listeners cover the subsequent Android layout transition.
        void nativeSetImmersiveVideoMode(true).then(scheduleViewportSync);
        void nativeSetVideoOrientation('landscape').then(scheduleViewportSync);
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
        removeViewportSync();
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
