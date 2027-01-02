import React, { forwardRef, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { HTMLAttributes, ReactNode } from 'react';
import { computeVideoViewportInsets } from '../utils/videoFullscreenViewport';
import {
  isNativeAndroid,
  nativeSetImmersiveVideoMode,
  nativeSetVideoKeepScreenOn,
  nativeSetVideoOrientation,
  nativeSetVideoScreenBrightness,
} from '../utils/capacitorBridge';

type VideoPlayerSurfaceProps = HTMLAttributes<HTMLElement> & {
  fullscreen: boolean;
  lockLandscape?: boolean;
  keepScreenOn?: boolean;
  /** When collapsed, remove the inline layout reservation while the fixed mini-player stays visible. */
  collapsed?: boolean;
  children: ReactNode;
};

/**
 * Keep the player in a stable React portal attached to document.body.
 * The old implementation imperatively moved a React-managed section out of
 * #root during fullscreen. React's delegated click/pointer handlers are rooted
 * at the original container, so controls inside that moved subtree could stop
 * receiving events or behave inconsistently after a tap. A portal preserves
 * React's event propagation while keeping the iframe mounted across fullscreen
 * transitions.
 */
export const VideoPlayerSurface = forwardRef<HTMLElement, VideoPlayerSurfaceProps>(
  ({ fullscreen, lockLandscape = true, keepScreenOn = true, collapsed = false, children, style, ...sectionProps }, forwardedRef) => {
    const [portalHost] = useState<HTMLDivElement | null>(() =>
      typeof document !== 'undefined' ? document.createElement('div') : null,
    );
    const placeholderRef = useRef<HTMLDivElement | null>(null);
    const sectionRef = useRef<HTMLElement | null>(null);
    const previousFullscreenRef = useRef(false);
    const fullscreenActiveRef = useRef(fullscreen);
    const nativeFullscreenOpsRef = useRef<Promise<void>>(Promise.resolve());
    fullscreenActiveRef.current = fullscreen;

    // Serialize native window/orientation changes. Capacitor calls can finish
    // asynchronously; without a queue, a delayed "enter" may overtake "exit"
    // on Android devices during rapid fullscreen toggles.
    const enqueueNativeFullscreenTransition = (active: boolean) => {
      const applyTransition = async () => {
        if (active) {
          // Rotate first. Never hide system bars or paint the immersive window
          // until Android has positively confirmed a stable landscape layout.
          const landscapeReady = await nativeSetVideoOrientation(lockLandscape ? 'landscape' : 'auto');
          if (lockLandscape && !landscapeReady) {
            window.dispatchEvent(new Event('vl-native-video-fullscreen-failed'));
            return;
          }
          await nativeSetVideoKeepScreenOn(keepScreenOn);
          const immersiveReady = await nativeSetImmersiveVideoMode(true);
          if (!immersiveReady) {
            window.dispatchEvent(new Event('vl-native-video-fullscreen-failed'));
            return;
          }
        } else {
          await nativeSetImmersiveVideoMode(false);
          await nativeSetVideoOrientation('auto');
          await nativeSetVideoKeepScreenOn(false);
          await nativeSetVideoScreenBrightness(-1);
        }
      };
      nativeFullscreenOpsRef.current = nativeFullscreenOpsRef.current.then(
        applyTransition,
        applyTransition,
      ).then(() => {
        // Android bridge resolves after its decor dimensions settle; remeasure the
        // WebView viewport only after that native transition has completed.
        if (!active && fullscreenActiveRef.current) return;
        window.dispatchEvent(new Event('vl-native-video-window-settled'));
        window.requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
      });
    };

    const setRef = (node: HTMLElement | null) => {
      sectionRef.current = node;
      if (typeof forwardedRef === 'function') forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    };

    useLayoutEffect(() => {
      if (!portalHost || typeof document === 'undefined') return;
      portalHost.dataset.vlVideoPlayer = 'true';
      portalHost.style.position = 'fixed';
      portalHost.style.zIndex = fullscreen ? '2147483000' : '1';
      portalHost.style.pointerEvents = 'auto';
      portalHost.style.margin = '0';
      portalHost.style.padding = '0';
      portalHost.style.border = '0';
      portalHost.style.background = 'transparent';
      document.body.appendChild(portalHost);
      return () => {
        if (portalHost.parentNode) portalHost.parentNode.removeChild(portalHost);
      };
    }, [portalHost]);

    // In normal mode the portal surface is visually anchored to a layout
    // placeholder at its original position. The player DOM itself never leaves
    // the React portal, so the YouTube iframe and React controls remain stable.
    useLayoutEffect(() => {
      if (!portalHost || fullscreen) return;
      const placeholder = placeholderRef.current;
      const section = sectionRef.current;
      if (!placeholder || !section) return;
      let frame = 0;
      let observer: ResizeObserver | null = null;
      const sync = () => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          const rect = placeholder.getBoundingClientRect();
          portalHost.style.left = `${rect.left}px`;
          portalHost.style.top = `${rect.top}px`;
          portalHost.style.width = `${rect.width}px`;
          // A collapsed mini-player is fixed to the viewport, not part of the
          // document flow. Keep its portal visible but release the old inline slot.
          portalHost.style.height = collapsed ? '0px' : 'auto';
          portalHost.style.right = 'auto';
          portalHost.style.bottom = 'auto';
          portalHost.style.overflow = 'visible';
          portalHost.style.visibility = rect.width > 0 && (collapsed || rect.height > 0) ? 'visible' : 'hidden';
          const sectionHeight = section.getBoundingClientRect().height;
          placeholder.style.height = collapsed
            ? '0px'
            : sectionHeight > 0 ? `${sectionHeight}px` : '1px';
        });
      };
      sync();
      window.addEventListener('scroll', sync, true);
      window.addEventListener('resize', sync);
      window.visualViewport?.addEventListener('resize', sync);
      window.visualViewport?.addEventListener('scroll', sync);
      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(sync);
        observer.observe(placeholder);
        observer.observe(section);
      }
      return () => {
        cancelAnimationFrame(frame);
        window.removeEventListener('scroll', sync, true);
        window.removeEventListener('resize', sync);
        window.visualViewport?.removeEventListener('resize', sync);
        window.visualViewport?.removeEventListener('scroll', sync);
        observer?.disconnect();
      };
    }, [portalHost, fullscreen, collapsed]);

    useEffect(() => {
      const node = sectionRef.current;
      if (!node || !portalHost || typeof document === 'undefined') return;

      let viewportFrame: number | null = null;
      let viewportObserver: ResizeObserver | null = null;
      let viewportSyncActive = true;
      const visualViewport = window.visualViewport;
      const orientation = window.screen?.orientation;

      const syncFullscreenViewport = () => {
        const root = document.documentElement;
        const layoutWidth = window.innerWidth || root.clientWidth;
        const layoutHeight = window.innerHeight || root.clientHeight;
        // Android fullscreen is already made immersive by the native window.
        // WebView's VisualViewport can continue reporting the pre-immersive
        // safe rectangle (or stale offsets) after rotation; applying those
        // insets here shrinks the single app-WebView player surface. Use the full
        // layout viewport on Android and retain VisualViewport handling in browsers.
        const insets = isNativeAndroid()
          ? { left: 0, top: 0, right: 0, bottom: 0 }
          : computeVideoViewportInsets(
              layoutWidth,
              layoutHeight,
              visualViewport
                ? { width: visualViewport.width, height: visualViewport.height, offsetLeft: visualViewport.offsetLeft, offsetTop: visualViewport.offsetTop }
                : null,
            );
        portalHost.style.left = `${insets.left}px`;
        portalHost.style.top = `${insets.top}px`;
        portalHost.style.right = `${insets.right}px`;
        portalHost.style.bottom = `${insets.bottom}px`;
        portalHost.style.width = 'auto';
        portalHost.style.height = 'auto';
        node.style.setProperty('--vl-video-viewport-left', `${insets.left}px`);
        node.style.setProperty('--vl-video-viewport-top', `${insets.top}px`);
        node.style.setProperty('--vl-video-viewport-right', `${insets.right}px`);
        node.style.setProperty('--vl-video-viewport-bottom', `${insets.bottom}px`);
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
      portalHost.style.zIndex = fullscreen ? '2147483000' : '1';
      portalHost.style.visibility = 'visible';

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
        syncFullscreenViewport();
        scheduleViewportSync();
        enqueueNativeFullscreenTransition(true);
      } else {
        if (previousFullscreenRef.current) {
          enqueueNativeFullscreenTransition(false);
        }
        portalHost.style.right = 'auto';
        portalHost.style.bottom = 'auto';
      }
      previousFullscreenRef.current = fullscreen;

      return () => {
        removeViewportSync();
        document.documentElement.classList.remove('vl-video-fullscreen-active');
        document.body.classList.remove('vl-video-fullscreen-active');
      };
    }, [fullscreen, portalHost, lockLandscape, keepScreenOn]);

    // If the player is removed while fullscreen, restore native window state.
    // This is separate from the dependency cleanup above, which also runs on
    // ordinary fullscreen transitions.
    useEffect(() => () => {
      if (fullscreenActiveRef.current) {
        enqueueNativeFullscreenTransition(false);
        fullscreenActiveRef.current = false;
      }
    }, []);

    if (!portalHost) return <section ref={setRef} {...sectionProps} style={style}>{children}</section>;

    return (
      <>
        <div ref={placeholderRef} aria-hidden="true" className="w-full min-w-0" style={{ height: '1px', visibility: 'hidden', pointerEvents: 'none' }} />
        {createPortal(<section ref={setRef} {...sectionProps} style={style}>{children}</section>, portalHost)}
      </>
    );
  }
);

VideoPlayerSurface.displayName = 'VideoPlayerSurface';
