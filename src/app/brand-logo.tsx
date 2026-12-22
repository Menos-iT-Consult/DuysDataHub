import Image from "next/image";

type BrandLogoProps = {
  width: number;
  height: number;
  className?: string;
  priority?: boolean;
};

export function BrandLogo({ width, height, className = "", priority = false }: BrandLogoProps) {
  return (
    <Image
      src="/images/DuysDataHub%20Logo.png"
      alt="DuysDataHub"
      width={width}
      height={height}
      className={`brand-logo-image ${className}`}
      priority={priority}
    />
  );
}
