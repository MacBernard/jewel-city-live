import React, { useEffect, useRef, useState } from "react";
import { AlertBanner, OutputMode, RenderedSlide, ThemeStyleRule } from "../types/domain";
import { JEWEL_CITY_ROYAL_THEME } from "../lib/storage";
import { parseFeedEmbed } from "../lib/mediaLibrary";
import { resolveSlideTransition } from "../lib/slideAutoFit";
import { renderRichSlideText, stripRichMarkup } from "../lib/richText";
import { MediaTransport } from "./MediaTransport";
import { MediaTransportState } from "../types/domain";
import { getLogoOverride } from "../lib/logoOverride";
import { JewelDiamondLogo } from "./JewelDiamondLogo";

interface SlideCanvasProps {
  slide: RenderedSlide | null;
  mode: OutputMode;
  alert?: AlertBanner | null;
  scale?: "thumbnail" | "monitor" | "fullscreen";
  className?: string;
  /** Roadmap P1: show play/pause/seek/loop transport controls over video & audio slides (preview). */
  showTransport?: boolean;
  /** Roadmap P1: exposes the live media element so another window (console) can drive it over the bus. */
  mediaElementRef?: React.MutableRefObject<HTMLVideoElement | null>;
}

export const SlideCanvas: React.FC<SlideCanvasProps> = ({
  slide,
  mode,
  alert,
  scale = "monitor",
  className = "",
  showTransport = false,
  mediaElementRef,
}) => {
  const theme = slide?.theme ?? JEWEL_CITY_ROYAL_THEME;
  const safeBg = theme?.background ?? JEWEL_CITY_ROYAL_THEME.background;

  // Dynamic container-aware scaling relative to 1080p reference height so 720p,
  // 150%-DPI projectors, 4K displays, resized monitors, and thumbnails match auto-fit 1:1.
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [measuredHeight, setMeasuredHeight] = useState<number>(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = () => {
      const h = el.clientHeight;
      if (h > 0) setMeasuredHeight(h);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fallbackScale = scale === "fullscreen" ? 1 : scale === "monitor" ? 0.34 : 0.17;
  const scaleFactor = measuredHeight > 0 ? measuredHeight / 1080 : fallbackScale;

  const getRule = (): ThemeStyleRule => {
    if (!slide) return theme?.slide ?? JEWEL_CITY_ROYAL_THEME.slide;
    switch (slide.kind) {
      case "song":
        return theme?.song ?? JEWEL_CITY_ROYAL_THEME.song;
      case "scripture":
        return theme?.scripture ?? JEWEL_CITY_ROYAL_THEME.scripture;
      case "announcement":
        return theme?.announcement ?? JEWEL_CITY_ROYAL_THEME.announcement;
      default:
        return theme?.slide ?? JEWEL_CITY_ROYAL_THEME.slide;
    }
  };

  const rule = getRule();

  // B44: optional media override for the standby (F3) logo screen, set by right-click > Set as default logo
  const logoOverride = mode === "logo" ? getLogoOverride() : null;
  // B44: media layout (fit / zoom / position) chosen by right-click > Edit layout
  const mediaLayoutStyle = (): React.CSSProperties => {
    const lo = slide?.mediaLayout;
    if (!lo) return {};
    const objectFit = lo.fit === "stretch" ? "fill" : lo.fit;
    const style: React.CSSProperties = { objectFit, objectPosition: `${lo.posX ?? 50}% ${lo.posY ?? 50}%` };
    if (lo.zoom && lo.zoom !== 1) style.transform = `scale(${lo.zoom})`;
    return style;
  };


  const backgroundStyle = (): React.CSSProperties => {
    if (mode === "black") {
      return { backgroundColor: "#000000" };
    }
    if (mode === "logo") {
      return {
        background: "linear-gradient(160deg, #0F172A 0%, #020617 100%)",
      };
    }
    const bg = safeBg;
    if (bg.kind === "solid") {
      return { backgroundColor: bg.colorStart };
    }
    if (bg.kind === "image" && bg.mediaSrc) {
      const safeCssUrl = bg.mediaSrc.replace(/["\\\r\n]/g, "");
      return {
        backgroundImage: `url("${safeCssUrl}")`,
        backgroundSize: "cover",
        backgroundPosition: "center",
      };
    }
    return {
      background: `linear-gradient(${bg.angleDeg ?? 145}deg, ${bg.colorStart} 0%, ${bg.colorEnd ?? "#1B050B"} 100%)`,
    };
  };

  const justifyContent =
    rule.verticalAlign === "top"
      ? "flex-start"
      : rule.verticalAlign === "bottom"
      ? "flex-end"
      : "center";

  const textAlign = rule.align;

  // Item 17 / B28: Auto-Fit. Theme toggle: OFF pins the body to the theme's fixed size;
  // ON shrinks long content to fit AND grows short content toward filling the slide.
  const autoFitOn = rule.autoFit !== false;
  const displayBody = slide?.arrangedBody ?? slide?.body ?? "";
  const bodyLength = displayBody ? stripRichMarkup(displayBody).length : 0;
  const shrinkFactor =
    slide?.kind === "scripture"
      ? bodyLength > 260
        ? 0.78
        : bodyLength > 180
        ? 0.88
        : 1
      : bodyLength > 220
      ? 0.84
      : 1;
  const growFactor = bodyLength < 70 ? 1.3 : bodyLength < 130 ? 1.15 : 1;
  const growCeiling = rule.maxFontSizePx ?? Math.round(rule.fontSizePx * 1.35);
  const baseBodyRefPx =
    slide?.autoFitApplied && slide.fittedFontSizePx
      ? slide.fittedFontSizePx
      : rule.fontSizePx * shrinkFactor * growFactor;
  const computedBodySize = autoFitOn
    ? Math.max(9, Math.min(growCeiling, Math.round(baseBodyRefPx * scaleFactor)))
    : Math.max(9, Math.round(rule.fontSizePx * scaleFactor));
  const computedHeadingSize = Math.max(10, Math.round(rule.fontSizePx * 0.62 * scaleFactor));
  const slideTransition = resolveSlideTransition(rule);

  // Roadmap P1: media transport. Track the mounted video/audio element so the
  // preview overlay can offer play/pause/seek/loop, and expose the element so
  // the Main Output window can be driven from the console over the event bus.
  const mediaElRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);
  const songAudioElsRef = useRef<(HTMLAudioElement | null)[]>([]);

  // Roadmap P1 split tracks: track 0 (instruments, "L") and track 1 (vocals, "R")
  // crossfade by volume with the song's balance (-1 instruments only … +1 vocals only).
  React.useEffect(() => {
    const els = songAudioElsRef.current.filter(Boolean) as HTMLAudioElement[];
    if (els.length === 0) return;
    const b = Math.max(-1, Math.min(1, slide?.songAudio?.balance ?? 0));
    els.forEach((el, i) => {
      if (!el) return;
      el.volume = els.length === 2 ? (i === 0 ? 0.5 * (1 - b) : 0.5 * (1 + b)) : 1;
    });
  }, [slide?.songAudio?.balance, slide?.id, slide?.songAudio?.srcs.length]);

  const eachMediaEl = (fn: (el: HTMLAudioElement | HTMLVideoElement) => void) => {
    [mediaElRef.current, ...songAudioElsRef.current].forEach((el) => {
      if (el) fn(el as HTMLAudioElement | HTMLVideoElement);
    });
  };
  const [mediaState, setMediaState] = useState<MediaTransportState | null>(null);
  const bindMediaElement = React.useCallback(
    (el: HTMLVideoElement | HTMLAudioElement | null) => {
      mediaElRef.current = el;
      if (mediaElementRef) mediaElementRef.current = (el as HTMLVideoElement) ?? null;
      if (!el) {
        setMediaState(null);
        return;
      }
      const update = () =>
        setMediaState({
          playing: !el.paused && !el.ended,
          currentTimeSec: el.currentTime,
          durationSec: el.duration || 0,
          loop: el.loop,
          muted: el.muted,
        });
      el.addEventListener("timeupdate", update);
      el.addEventListener("play", update);
      el.addEventListener("pause", update);
      el.addEventListener("durationchange", update);
      el.addEventListener("ended", update);
      update();
    },
    [mediaElementRef]
  );

  const toggleMediaPlay = () => {
    let acted = false;
    eachMediaEl((el) => {
      acted = true;
      if (el.paused) void el.play().catch(() => {});
      else el.pause();
    });
    if (!acted && mediaElRef.current) return;
  };
  const computedFooterSize = Math.max(8, Math.round(rule.fontSizePx * 0.44 * scaleFactor));

  return (
    <div
      ref={containerRef}
      className={`slide-canvas-preserve relative aspect-video w-full overflow-hidden select-none ${className}`}
      style={backgroundStyle()}
    >
      {/* Background Video if theme uses video */}
      {mode !== "black" && mode !== "logo" && safeBg.kind === "video" && safeBg.mediaSrc && (
        <video
          src={safeBg.mediaSrc}
          autoPlay
          loop
          muted
          playsInline
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}

      {/* Subtle Jewel City ornamental corner glow on gradient backgrounds */}
      {mode !== "black" && mode !== "logo" && safeBg.kind === "gradient" && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse at 50% 0%, rgba(212,175,55,0.14) 0%, transparent 58%)",
          }}
        />
      )}

      {/* Scrim overlay */}
      {mode !== "black" && mode !== "logo" && safeBg.scrimOpacity > 0 && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{ backgroundColor: `rgba(0, 0, 0, ${safeBg.scrimOpacity})` }}
        />
      )}

      {/* Media Slide (Image, Video, Live Feed, Audio, or Document) */}
      {mode === "live" && slide?.kind === "media" && slide.mediaSrc && (() => {
        if (slide.mediaKind === "video") {
          return (
            <video
              ref={bindMediaElement}
              src={slide.mediaSrc}
              poster={slide.mediaPosterSrc}
              autoPlay
              loop
              muted={scale !== "fullscreen"}
              playsInline
              className="absolute inset-0 h-full w-full bg-black"
              style={mediaLayoutStyle()}
            />
          );
        }
        if (slide.mediaKind === "feed") {
          const embed = parseFeedEmbed(slide.mediaSrc, scale !== "fullscreen");
          if (embed.kind === "video") {
            return (
              <video
                src={embed.url}
                autoPlay
                muted={scale !== "fullscreen"}
                playsInline
                className="absolute inset-0 h-full w-full object-contain bg-black"
              />
            );
          }
          if (embed.kind === "mjpeg") {
            return (
              <img
                src={embed.url}
                alt={slide.label}
                className="absolute inset-0 h-full w-full object-contain bg-black"
              />
            );
          }
          if (scale === "thumbnail" && embed.kind === "youtube" && embed.youtubeId) {
            return (
              <img
                src={`https://i.ytimg.com/vi/${embed.youtubeId}/hqdefault.jpg`}
                alt={slide.label}
                className="absolute inset-0 h-full w-full object-cover bg-black"
              />
            );
          }
          if (!embed.url) {
            return (
              <div className="absolute inset-0 flex items-center justify-center bg-black/90 text-xs text-red-300">
                Blocked unsafe feed URL (only http:// and https:// streams are permitted).
              </div>
            );
          }
          // B44: many sites (Google Search, bible.com, ...) send X-Frame-Options/CSP
          // and refuse to be embedded in ANY app; the browser shows "refused to connect".
          // Keep the embed attempt, but give the operator an escape hatch.
          return (
            <>
              <iframe
                src={embed.url}
                title={slide.label}
                sandbox="allow-scripts allow-same-origin allow-presentation"
                referrerPolicy="strict-origin-when-cross-origin"
                allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
                allowFullScreen
                className="absolute inset-0 h-full w-full border-0 bg-black"
              />
              {embed.kind === "iframe" && scale !== "thumbnail" && (
                <div
                  className="absolute bottom-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-white/15 bg-black/70 px-3 py-1.5 opacity-60 transition-opacity hover:opacity-100"
                  title="Some sites (Google Search, bible.com, Facebook...) refuse to open inside presentation apps. If this page is blank or says 'refused to connect', open it in your browser instead."
                >
                  <span className="text-[11px] text-neutral-300">
                    Blank or "refused to connect"? That site blocks embedding.
                  </span>
                  <button
                    type="button"
                    onClick={() => embed.url && window.open(embed.url, "_blank", "noopener")}
                    className="rounded-full bg-blue-600 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-blue-500"
                  >
                    Open in browser
                  </button>
                </div>
              )}
            </>
          );
        }
        if (slide.mediaKind === "audio") {
          return (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/85 p-[6%] text-center text-[#FBF7F0]">
              <div
                className="font-semibold tracking-wide"
                style={{ fontSize: Math.max(11, Math.round(36 * scaleFactor)) }}
              >
                {slide.label}
              </div>
              <div
                className="mt-1 uppercase tracking-widest text-[#D4AF37]"
                style={{ fontSize: Math.max(8, Math.round(16 * scaleFactor)) }}
              >
                Audio Playback
              </div>
              {(scale === "fullscreen" || (showTransport && scale !== "thumbnail")) && (
                <audio
                  ref={bindMediaElement}
                  src={slide.mediaSrc}
                  autoPlay={scale === "fullscreen"}
                  loop
                  className="hidden"
                />
              )}
            </div>
          );
        }
        if (slide.mediaKind === "document") {
          return slide.mediaPosterSrc ? (
            <img
              src={slide.mediaPosterSrc}
              alt={slide.label}
              className={`absolute inset-0 h-full w-full object-contain ${
                slide.isPresentationSlide ? "" : "bg-black"
              }`}
            />
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-neutral-950 p-[6%] text-center text-[#FBF7F0]">
              <div
                className="font-semibold"
                style={{ fontSize: Math.max(11, Math.round(36 * scaleFactor)) }}
              >
                {slide.label}
              </div>
              <div
                className="mt-1 uppercase tracking-widest text-[#D4AF37]"
                style={{ fontSize: Math.max(8, Math.round(16 * scaleFactor)) }}
              >
                Document
              </div>
            </div>
          );
        }
        return (
          <img
            src={slide.mediaSrc}
            alt={slide.label}
            className={`absolute inset-0 h-full w-full ${
              slide.isPresentationSlide ? "" : "bg-black"
            }`}
            style={mediaLayoutStyle()}
          />
        );
      })()}

      {/* B37: presentation slides with a background image/video keep their text on top (PowerPoint semantics) */}
      {mode === "live" &&
        slide?.kind === "media" &&
        slide.isPresentationSlide &&
        slide.mediaSrc &&
        (slide.heading || slide.body || slide.footer) &&
        (() => {
          const mediaText = slide.objectMediaSide === "left" ? "pr-[44%]" : "pl-[44%]";
          const objectText = slide.objectMediaSide ? (slide.objectMediaSide === "left" ? "pl-[44%]" : "pr-[44%]") : "";
          return (
            <div
              className={`absolute inset-0 z-10 flex flex-col justify-center px-[8%] py-[6%] ${objectText || mediaText}`}
              style={{ textAlign: "left" }}
            >
              {slide.heading && (
                <div
                  className="mb-[1.5%] font-bold tracking-wide"
                  style={{
                    fontSize: Math.max(10, Math.round(40 * scaleFactor)),
                    color: slide.textColorOverride || "#FBF7F0",
                    textShadow: "0 2px 14px rgba(0,0,0,0.75)",
                  }}
                >
                  {renderRichSlideText(slide.heading)}
                </div>
              )}
              {slide.body && (
                <div
                  className="whitespace-pre-wrap"
                  style={{
                    fontSize: Math.max(9, Math.round(30 * scaleFactor)),
                    lineHeight: 1.35,
                    color: slide.textColorOverride || "#FBF7F0",
                    textShadow: "0 2px 12px rgba(0,0,0,0.8)",
                  }}
                >
                  {renderRichSlideText(slide.body)}
                </div>
              )}
              {slide.footer && (
                <div
                  className="mt-[2%] uppercase tracking-widest"
                  style={{
                    fontSize: Math.max(8, Math.round(18 * scaleFactor)),
                    color: slide.accentColorOverride || "#D4AF37",
                    textShadow: "0 2px 10px rgba(0,0,0,0.7)",
                  }}
                >
                  {slide.footer}
                </div>
              )}
            </div>
          );
        })()}

      {/* B37: PowerPoint-style object media (image/video) beside the slide text */}
      {mode === "live" && slide && slide.objectMediaSrc && (
        <div
          className={`absolute inset-y-0 z-20 flex items-center justify-center p-[2.5%] ${
            slide.objectMediaSide === "left" ? "left-0 w-[40%]" : "right-0 w-[40%]"
          }`}
        >
          {slide.objectMediaKind === "video" ? (
            <video
              src={slide.objectMediaSrc}
              autoPlay={scale === "fullscreen"}
              loop
              muted
              playsInline
              className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
            />
          ) : (
            <img
              src={slide.objectMediaSrc}
              alt={slide.label}
              className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
            />
          )}
        </div>
      )}

      {/* Roadmap P1: song backing audio (split tracks) for live song slides */}
      {mode === "live" &&
        slide?.songAudio &&
        slide.songAudio.srcs.length > 0 &&
        (scale === "fullscreen" || showTransport) &&
        slide.songAudio.srcs.slice(0, 2).map((src, i) => (
          <audio
            key={`${slide.id}-song-audio-${i}`}
            ref={(el) => {
              songAudioElsRef.current[i] = el;
              if (i === 0) bindMediaElement(el);
            }}
            src={src}
            autoPlay={scale === "fullscreen"}
            loop
            className="hidden"
          />
        ))}

      {/* Roadmap P1: media transport overlay (Preview only) */}
      {showTransport &&
        mediaState &&
        (slide?.mediaKind === "video" || slide?.mediaKind === "audio") && (
          <MediaTransport
            state={mediaState}
            onTogglePlay={toggleMediaPlay}
            onSeek={(t) => eachMediaEl((el) => (el.currentTime = t))}
            onToggleLoop={() =>
              eachMediaEl((el) => {
                el.loop = !el.loop;
              })
            }
            onRestart={() =>
              eachMediaEl((el) => {
                el.currentTime = 0;
                void el.play().catch(() => {});
              })
            }
          />
        )}

      {/* Logo Screen Mode (F3) */}
      {mode === "logo" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-[6%] text-center">
          {logoOverride ? (
            logoOverride.kind === "video" ? (
              <video
                src={logoOverride.mediaSrc}
                autoPlay
                loop
                muted
                playsInline
                className="drop-shadow-2xl"
                style={{
                  width: scale === "fullscreen" ? 148 : scale === "monitor" ? 52 : 28,
                  height: scale === "fullscreen" ? 148 : scale === "monitor" ? 52 : 28,
                  objectFit: "contain",
                }}
              />
            ) : (
              <img
                src={logoOverride.mediaSrc}
                alt="Standby logo"
                className="drop-shadow-2xl"
                style={{
                  width: scale === "fullscreen" ? 148 : scale === "monitor" ? 52 : 28,
                  height: scale === "fullscreen" ? 148 : scale === "monitor" ? 52 : 28,
                  objectFit: "contain",
                }}
              />
            )
          ) : (
            <div
              className="flex items-center justify-center drop-shadow-2xl"
              style={{
                width: scale === "fullscreen" ? 148 : scale === "monitor" ? 52 : 28,
                height: scale === "fullscreen" ? 148 : scale === "monitor" ? 52 : 28,
              }}
            >
              <JewelDiamondLogo className="h-full w-full" />
            </div>
          )}
          <div
            className="mt-[2.5%] font-bold tracking-[0.22em] text-[#FBF7F0]"
            style={{
              fontSize: Math.max(11, Math.round(52 * scaleFactor)),
              textShadow: "0 4px 24px rgba(0,0,0,0.65)",
            }}
          >
            JEWEL CITY PRESENTER
          </div>
          <div
            className="mt-[0.8%] tracking-[0.3em] uppercase text-[#D4AF37]"
            style={{ fontSize: Math.max(7, Math.round(20 * scaleFactor)) }}
          >
            WORD &amp; SPIRIT
          </div>
        </div>
      )}

      {/* Live Slide Content */}
      {mode === "live" && slide && slide.kind !== "media" && (
        <div
          key={slide.id}
          className="slide-fade relative z-10 flex h-full w-full flex-col"
          style={{
            animation: slideTransition.kind === "none" ? "none" : undefined,
            animationDuration: slideTransition.kind === "fade" ? `${slideTransition.ms}ms` : undefined,
            justifyContent,
            textAlign,
            fontFamily: rule.fontFamily,
            color: slide.textColorOverride || rule.textColor,
            paddingTop: `${rule.marginTopPct ?? 6.5}%`,
            paddingBottom: `${rule.marginBottomPct ?? 6.5}%`,
            // B53: per-side margin overrides fall back to the theme's shared side margin
            paddingLeft:
              slide?.objectMediaSide === "left" ? "44%" : `${rule.marginLeftPct ?? rule.marginXPct ?? 8}%`,
            paddingRight:
              slide?.objectMediaSide === "right" ? "44%" : `${rule.marginRightPct ?? rule.marginXPct ?? 8}%`,
          }}
        >
          {(() => {
            // B28 per-element placement: the heading band renders above the body by default,
            // or below it when the theme's title placement is set to "bottom".
            if (!slide.heading || (rule.headingPlacement ?? "top") !== "top") return null;
            return (
            <div
              className="mb-[2.2%] font-semibold tracking-wider"
              style={{
                fontSize: `${computedHeadingSize}px`,
                color: slide.accentColorOverride || rule.accentColor,
                textTransform: rule.uppercaseTitle ? "uppercase" : undefined,
                textShadow: rule.textShadow ? "0 2px 12px rgba(0,0,0,0.65)" : undefined,
              }}
            >
              {renderRichSlideText(slide.heading)}
            </div>
            );
          })()}

          {/* B28 per-element placement: footer above the body when the theme sets footerPlacement to "top". */}
          {(() => {
            if ((rule.footerPlacement ?? "bottom") !== "top") return null;
            const footerMode = rule.footerMode ?? "default";
            if (footerMode === "none") return null;
            const footerText = footerMode === "custom" ? rule.footerText?.trim() : slide.footer;
            if (!footerText) return null;
            return (
              <div
                className="mb-[3.2%] font-medium tracking-wide opacity-90"
                style={{
                  fontSize: `${computedFooterSize}px`,
                  color: slide.accentColorOverride || rule.accentColor,
                  textShadow: rule.textShadow ? "0 2px 10px rgba(0,0,0,0.65)" : undefined,
                }}
              >
                {footerText}
              </div>
            );
          })()}

          <div
            className="whitespace-pre-line leading-[1.35]"
            style={{
              fontSize: `${computedBodySize}px`,
              fontWeight: rule.fontWeight,
              fontStyle: rule.italic ? "italic" : undefined,
              textDecoration: rule.underline ? "underline" : undefined,
              textShadow: rule.textShadow ? "0 3px 18px rgba(0,0,0,0.75)" : undefined,
            }}
          >
            {renderRichSlideText(displayBody)}
          </div>

          {/* B28 per-element placement: the title below the body when headingPlacement is "bottom". */}
          {(() => {
            if (!slide.heading || (rule.headingPlacement ?? "top") !== "bottom") return null;
            return (
              <div
                className="mt-[2.2%] font-semibold tracking-wider"
                style={{
                  fontSize: `${computedHeadingSize}px`,
                  color: slide.accentColorOverride || rule.accentColor,
                  textTransform: rule.uppercaseTitle ? "uppercase" : undefined,
                  textShadow: rule.textShadow ? "0 2px 12px rgba(0,0,0,0.65)" : undefined,
                }}
              >
                {renderRichSlideText(slide.heading)}
              </div>
            );
          })()}

          {(() => {
            if ((rule.footerPlacement ?? "bottom") === "top") return null;
            const footerMode = rule.footerMode ?? "default";
            if (footerMode === "none") return null;
            const footerText = footerMode === "custom" ? rule.footerText?.trim() : slide.footer;
            if (!footerText) return null;
            return (
              <div
                className="mt-[3.2%] font-medium tracking-wide opacity-90"
                style={{
                  fontSize: `${computedFooterSize}px`,
                  color: slide.accentColorOverride || rule.accentColor,
                  textShadow: rule.textShadow ? "0 2px 10px rgba(0,0,0,0.65)" : undefined,
                }}
              >
                {footerText}
              </div>
            );
          })()}
        </div>
      )}

      {/* Urgent Congregation Alert Broadcast */}
      {alert && mode !== "black" && (
        <div
          className={`absolute inset-x-0 bottom-0 z-20 flex items-center justify-center px-[4%] py-[1.6%] font-semibold tracking-wide ${
            alert.severity === "urgent"
              ? "bg-[#8F152A]/95 text-[#FBF7F0] border-t-2 border-[#D4AF37]"
              : "bg-neutral-950/90 text-[#F0D78C] border-t border-[#D4AF37]/60"
          }`}
          style={{ fontSize: Math.max(9, Math.round(28 * scaleFactor)) }}
        >
          <span className="mr-[1.2%] rounded bg-[#D4AF37] px-[1%] py-[0.2%] font-bold uppercase text-[#24060F]">
            {alert.severity === "urgent" ? "NOTICE" : "INFO"}
          </span>
          <span className="truncate">{alert.message}</span>
        </div>
      )}
    </div>
  );
};
