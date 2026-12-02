import React, { useLayoutEffect, useRef, useCallback } from 'react';
import './ScrollStack.css';

export interface ScrollStackItemProps {
  children: React.ReactNode;
  itemClassName?: string;
}

export const ScrollStackItem: React.FC<ScrollStackItemProps> = ({
  children,
  itemClassName = '',
}) => (
  <div className={`scroll-stack-card ${itemClassName}`.trim()}>
    <div className="scroll-stack-card-inner">{children}</div>
  </div>
);

export interface ScrollStackProps {
  children: React.ReactNode;
  className?: string;
  itemDistance?: number;
  itemScale?: number;
  itemStackDistance?: number;
  stackPosition?: string;
  scaleEndPosition?: string;
  baseScale?: number;
  scaleDuration?: number;
  rotationAmount?: number;
  blurAmount?: number;
  useWindowScroll?: boolean;
  onStackComplete?: () => void;
}

type LenisLike = {
  scroll?: number;
  on: (event: string, cb: (e?: { scroll?: number }) => void) => void;
  off: (event: string, cb: (e?: { scroll?: number }) => void) => void;
};

const ScrollStack: React.FC<ScrollStackProps> = ({
  children,
  className = '',
  itemDistance = 80,
  itemScale = 0.03,
  itemStackDistance = 32,
  stackPosition = '15%',
  baseScale = 0.88,
  rotationAmount = 0,
  blurAmount = 0,
  useWindowScroll = true,
  onStackComplete,
}) => {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const stackCompletedRef = useRef(false);
  const cardsRef = useRef<HTMLElement[]>([]);
  const innerCardsRef = useRef<HTMLElement[]>([]);
  const initialTopsRef = useRef<number[]>([]);
  const stackStartPxRef = useRef<number>(0);
  const lastTransformsRef = useRef(new Map<number, { scale: number; rotation: number; blur: number }>());
  const rafScheduledRef = useRef(false);

  const calculateProgress = useCallback((scrollTop: number, start: number, end: number) => {
    if (end <= start) return scrollTop >= start ? 1 : 0;
    if (scrollTop <= start) return 0;
    if (scrollTop >= end) return 1;
    return (scrollTop - start) / (end - start);
  }, []);

  const parsePercentage = useCallback((value: string | number, containerHeight: number) => {
    if (typeof value === 'string' && value.includes('%')) {
      return (parseFloat(value) / 100) * containerHeight;
    }
    return typeof value === 'number' ? value : parseFloat(value);
  }, []);

  const getScrollTop = useCallback(
    (explicitScroll?: number) => {
      if (typeof explicitScroll === 'number' && Number.isFinite(explicitScroll)) {
        return explicitScroll;
      }
      if (useWindowScroll) {
        return window.scrollY || window.pageYOffset || 0;
      }
      return scrollerRef.current ? scrollerRef.current.scrollTop : 0;
    },
    [useWindowScroll]
  );

  const measureLayout = useCallback(() => {
    if (!scrollerRef.current || !cardsRef.current.length) return;

    const containerHeight = useWindowScroll
      ? window.innerHeight || 800
      : scrollerRef.current.clientHeight || 800;
    const stackPositionPx = Math.round(parsePercentage(stackPosition, containerHeight));
    stackStartPxRef.current = stackPositionPx;

    const cardCount = cardsRef.current.length;
    const innerHeights = innerCardsRef.current.map((inner, i) => {
      const card = cardsRef.current[i];
      return inner ? inner.offsetHeight : card ? card.offsetHeight : 0;
    });
    const maxCardHeight = Math.max(...innerHeights, 0);
    const minCardGap = Math.max(itemDistance, (cardCount - 1) * itemStackDistance);

    const inner = scrollerRef.current.querySelector('.scroll-stack-inner') as HTMLElement | null;
    const innerPaddingTop = inner ? parseFloat(getComputedStyle(inner).paddingTop) || 0 : 0;
    const scrollerRect = scrollerRef.current.getBoundingClientRect();
    const scrollerDocTop = useWindowScroll
      ? scrollerRect.top + (window.scrollY || window.pageYOffset || 0)
      : 0;

    // Match sticky bottom boundaries across all cards and compute sticky-invariant natural tops
    let runningTop = scrollerDocTop + innerPaddingTop;
    initialTopsRef.current = cardsRef.current.map((card, i) => {
      const cardTop = runningTop;
      const h = innerHeights[i] || 0;
      const extraBottom = Math.max(0, maxCardHeight - h + (cardCount - 1 - i) * itemStackDistance);
      const marginBottom = i < cardCount - 1 ? Math.max(0, minCardGap - extraBottom) : 0;

      card.style.top = `${stackPositionPx + i * itemStackDistance}px`;
      card.style.zIndex = `${i + 1}`;
      card.style.paddingBottom = `${extraBottom}px`;
      card.style.marginBottom = `${marginBottom}px`;

      runningTop += h + extraBottom + marginBottom;
      return cardTop;
    });
  }, [itemDistance, itemStackDistance, parsePercentage, stackPosition, useWindowScroll]);

  const updateCardTransforms = useCallback(
    (explicitScroll?: number) => {
      const cards = cardsRef.current;
      const innerCards = innerCardsRef.current;
      if (!cards.length) return;

      const scrollTop = getScrollTop(explicitScroll);
      const stackPositionPx = stackStartPxRef.current;
      const lastIndex = cards.length - 1;
      const lastCardTop = initialTopsRef.current[lastIndex] || 0;
      const lastPinStart = lastCardTop - (stackPositionPx + itemStackDistance * lastIndex);

      for (let i = 0; i < cards.length; i += 1) {
        const inner = innerCards[i];
        if (!inner) continue;

        const cardTop = initialTopsRef.current[i] || 0;
        const pinStart = cardTop - (stackPositionPx + itemStackDistance * i);

        // Smoothly scale card i from the moment it pins until the final card locks into place
        const progress =
          i === lastIndex
            ? 0
            : calculateProgress(scrollTop, pinStart, Math.max(pinStart + 1, lastPinStart));

        const targetScale = Math.min(1, baseScale + i * itemScale);
        const scale = 1 - progress * (1 - targetScale);
        const rotation = rotationAmount ? i * rotationAmount * progress : 0;

        let blur = 0;
        if (blurAmount && i < lastIndex) {
          let topCardIndex = 0;
          for (let j = 0; j < cards.length; j += 1) {
            const jTop = initialTopsRef.current[j] || 0;
            const jPin = jTop - (stackPositionPx + itemStackDistance * j);
            if (scrollTop >= jPin) {
              topCardIndex = j;
            }
          }
          if (i < topCardIndex) {
            blur = (topCardIndex - i) * blurAmount;
          }
        }

        const nextTransform = {
          scale: Math.round(scale * 10000) / 10000,
          rotation: Math.round(rotation * 100) / 100,
          blur: Math.round(blur * 10) / 10,
        };

        const prev = lastTransformsRef.current.get(i);
        const hasChanged =
          !prev ||
          Math.abs(prev.scale - nextTransform.scale) > 0.0002 ||
          Math.abs(prev.rotation - nextTransform.rotation) > 0.05 ||
          Math.abs(prev.blur - nextTransform.blur) > 0.1;

        if (hasChanged) {
          inner.style.transform = rotationAmount
            ? `scale3d(${nextTransform.scale}, ${nextTransform.scale}, 1) rotate(${nextTransform.rotation}deg)`
            : `scale3d(${nextTransform.scale}, ${nextTransform.scale}, 1)`;

          if (blurAmount) {
            inner.style.filter = nextTransform.blur > 0 ? `blur(${nextTransform.blur}px)` : '';
          }
          lastTransformsRef.current.set(i, nextTransform);
        }

        if (i === lastIndex) {
          const isInView = scrollTop >= pinStart;
          if (isInView && !stackCompletedRef.current) {
            stackCompletedRef.current = true;
            onStackComplete?.();
          } else if (!isInView && stackCompletedRef.current) {
            stackCompletedRef.current = false;
          }
        }
      }
    },
    [
      baseScale,
      blurAmount,
      calculateProgress,
      getScrollTop,
      itemScale,
      itemStackDistance,
      onStackComplete,
      rotationAmount,
    ]
  );

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;

    const cards = Array.from(scroller.querySelectorAll('.scroll-stack-card')) as HTMLElement[];
    const innerCards = cards.map(
      (card) => (card.querySelector('.scroll-stack-card-inner') as HTMLElement) || card
    );

    cardsRef.current = cards;
    innerCardsRef.current = innerCards;

    measureLayout();
    updateCardTransforms();

    const globalLenis = (window as unknown as { __lenis?: LenisLike }).__lenis;

    // Update transforms synchronously inside Lenis's RAF callback to avoid 1-frame phase lag
    const onLenisScroll = (e?: { scroll?: number }) => {
      updateCardTransforms(e?.scroll);
    };

    const onNativeScroll = () => {
      if (!rafScheduledRef.current) {
        rafScheduledRef.current = true;
        requestAnimationFrame(() => {
          updateCardTransforms();
          rafScheduledRef.current = false;
        });
      }
    };

    if (globalLenis) {
      globalLenis.on('scroll', onLenisScroll);
    } else if (useWindowScroll) {
      window.addEventListener('scroll', onNativeScroll, { passive: true });
    } else {
      scroller.addEventListener('scroll', onNativeScroll, { passive: true });
    }

    const onResize = () => {
      measureLayout();
      updateCardTransforms(globalLenis?.scroll);
    };
    window.addEventListener('resize', onResize, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (window.ResizeObserver) {
      resizeObserver = new ResizeObserver(() => {
        measureLayout();
        updateCardTransforms(globalLenis?.scroll);
      });
      resizeObserver.observe(scroller);
    }

    if (document.fonts?.ready) {
      document.fonts.ready.then(() => {
        measureLayout();
        updateCardTransforms(globalLenis?.scroll);
      });
    }

    return () => {
      if (globalLenis) {
        globalLenis.off('scroll', onLenisScroll);
      } else if (useWindowScroll) {
        window.removeEventListener('scroll', onNativeScroll);
      } else {
        scroller.removeEventListener('scroll', onNativeScroll);
      }
      window.removeEventListener('resize', onResize);
      resizeObserver?.disconnect();

      stackCompletedRef.current = false;
      cardsRef.current = [];
      innerCardsRef.current = [];
      initialTopsRef.current = [];
      lastTransformsRef.current.clear();
      rafScheduledRef.current = false;
    };
  }, [measureLayout, updateCardTransforms, useWindowScroll]);

  return (
    <div className={`scroll-stack-scroller ${className}`.trim()} ref={scrollerRef}>
      <div className="scroll-stack-inner">
        {children}
        <div className="scroll-stack-end" />
      </div>
    </div>
  );
};

export default ScrollStack;
