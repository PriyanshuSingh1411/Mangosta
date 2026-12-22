import Image from "next/image";

/**
 * The hand that pulls the ticket out of the printer and holds it: a 3D
 * render (thumb pressed on the front of the ticket, fingers behind it,
 * MANGOSTA-black sleeve with a lime cuff). The part of the hand behind the
 * ticket is already cut away in the image, and the thumb's shadow on the
 * ticket is baked in, so the image is simply laid over the ticket's right
 * edge (see .refer-hand in globals.css).
 *
 * Rendered from the open-source "generic-hand" 3D model of
 * @webxr-input-profiles/assets (MIT License, Copyright (c) 2019 Amazon).
 */
export default function GrabHand({ className = "" }: { className?: string }) {
  return (
    <Image
      src="/images/refer-hand.png"
      alt=""
      aria-hidden="true"
      width={1125}
      height={566}
      draggable={false}
      priority
      className={className}
    />
  );
}
