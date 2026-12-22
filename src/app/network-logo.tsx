import Image from "next/image";
import type { CSSProperties } from "react";

const networkImages: Record<string, { src: string; alt: string }> = {
  mtn: { src: "/images/mtn.jpg", alt: "MTN" },
  telecel: { src: "/images/telecel.png", alt: "Telecel" },
  airteltigo: { src: "/images/at.png", alt: "AirtelTigo" },
};

type NetworkLogoProps = {
  networkId: string;
  networkName: string;
  size?: number;
  className?: string;
  style?: CSSProperties;
};

export function NetworkLogo({
  networkId,
  networkName,
  size = 39,
  className = "",
  style,
}: NetworkLogoProps) {
  const image = networkImages[networkId];
  if (!image) {
    return (
      <span
        className={`network-logo ${className}`}
        style={{ width: size, height: size, ...style }}
        aria-label={networkName}
      >
        {networkName.slice(0, 1)}
      </span>
    );
  }
  return (
    <span
      className={`network-logo ${className}`}
      style={{ width: size, height: size, ...style }}
    >
      <Image
        src={image.src}
        alt={image.alt}
        width={size}
        height={size}
        className="network-logo-image"
      />
    </span>
  );
}
