/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';

/**
 * A small round profile picture.
 *
 * With an image URL (later: the photo from a Google account) it shows that photo.
 * Without one, or if the photo fails to load, it draws a circle with the first letter of the email.
 * The colour comes from the email itself, so the same person always gets the same colour with no image stored anywhere.
 */

interface AvatarProps {
  email: string;
  /** A picture to show instead of the letter. Leave out to use the letter. */
  imageUrl?: string | null;
  /** Width and height in pixels. */
  size?: number;
}

// Turns any text into a number from 0 to 359 (a colour on the colour wheel). The same text always gives the same number.
function hueFromText(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = (hash * 31 + text.charCodeAt(i)) % 360;
  }
  return hash;
}

export default function Avatar({ email, imageUrl, size = 32 }: AvatarProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const showImage = Boolean(imageUrl) && !imageFailed;
  const letter = (email.trim()[0] ?? '?').toUpperCase();
  const hue = hueFromText(email.trim().toLowerCase());

  return (
    <span
      title={email}
      aria-label={`Signed in as ${email}`}
      role="img"
      className="inline-flex items-center justify-center rounded-full overflow-hidden shrink-0 select-none font-f1-title font-black text-white"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.45),
        // Fixed saturation and lightness keep every colour readable with white text; only the hue changes
        backgroundColor: showImage ? undefined : `hsl(${hue} 55% 38%)`,
      }}
    >
      {showImage ? (
        <img
          src={imageUrl!}
          alt=""
          width={size}
          height={size}
          referrerPolicy="no-referrer" // Google photo links can refuse requests that carry our address
          onError={() => setImageFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        letter
      )}
    </span>
  );
}
