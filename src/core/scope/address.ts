/**
 * Address classification for Mapper's scope policy (Section 25.3).
 *
 * Pure functions only. No network access, no dependencies.
 * Mapper uses this module to decide if an address is public, private or
 * forbidden before it sends any request.
 */

export type AddressClass =
  | "public"
  | "private"
  | "loopback"
  | "link-local"
  | "cloud-metadata"
  | "carrier-grade-nat"
  | "reserved"
  | "documentation"
  | "multicast"
  | "unspecified"
  | "invalid";

/** A single dotted-decimal part. Leading zeros are rejected on purpose. */
const IPV4_PART = /^(0|[1-9]\d{0,2})$/;

/** Parse a dotted-decimal IPv4 address to a 32-bit number. */
export function parseIPv4(input: string): number | null {
  const parts = input.split(".");
  if (parts.length !== 4) {
    return null;
  }

  let value = 0;
  for (const part of parts) {
    if (!IPV4_PART.test(part)) {
      return null;
    }
    const octet = Number(part);
    if (octet > 255) {
      return null;
    }
    value = value * 256 + octet;
  }

  return value >>> 0;
}

function inCidr(value: number, base: string, bits: number): boolean {
  const baseValue = parseIPv4(base);
  if (baseValue === null) {
    return false;
  }
  if (bits === 0) {
    return true;
  }
  const mask = (0xffffffff << (32 - bits)) >>> 0;
  return ((value & mask) >>> 0) === ((baseValue & mask) >>> 0);
}

/** Classify an IPv4 address that is already parsed to a 32-bit number. */
export function classifyIPv4(value: number): AddressClass {
  // Cloud metadata first: 169.254.169.254 (AWS, GCP, Azure, OpenStack) and
  // 169.254.170.2 (ECS task metadata). Both must stay blocked in all modes.
  if (inCidr(value, "169.254.169.254", 32) || inCidr(value, "169.254.170.2", 32)) {
    return "cloud-metadata";
  }

  if (inCidr(value, "0.0.0.0", 8)) return "unspecified";
  if (inCidr(value, "127.0.0.0", 8)) return "loopback";
  if (inCidr(value, "169.254.0.0", 16)) return "link-local";

  if (inCidr(value, "10.0.0.0", 8)) return "private";
  if (inCidr(value, "172.16.0.0", 12)) return "private";
  if (inCidr(value, "192.168.0.0", 16)) return "private";

  if (inCidr(value, "100.64.0.0", 10)) return "carrier-grade-nat";

  if (
    inCidr(value, "192.0.2.0", 24) ||
    inCidr(value, "198.51.100.0", 24) ||
    inCidr(value, "203.0.113.0", 24)
  ) {
    return "documentation";
  }

  if (inCidr(value, "224.0.0.0", 4)) return "multicast";

  if (
    inCidr(value, "240.0.0.0", 4) ||
    inCidr(value, "192.0.0.0", 24) ||
    inCidr(value, "198.18.0.0", 15) ||
    inCidr(value, "192.88.99.0", 24)
  ) {
    return "reserved";
  }

  return "public";
}

/**
 * Parse an IPv6 address to eight 16-bit groups.
 * Accepts brackets, a zone identifier and an embedded IPv4 tail.
 */
export function parseIPv6(input: string): number[] | null {
  let text = input.trim().toLowerCase();

  if (text.startsWith("[") && text.endsWith("]")) {
    text = text.slice(1, -1);
  }
  if (text === "") {
    return null;
  }

  const zone = text.indexOf("%");
  if (zone !== -1) {
    text = text.slice(0, zone);
  }

  const firstDouble = text.indexOf("::");
  if (firstDouble !== -1 && text.indexOf("::", firstDouble + 1) !== -1) {
    return null;
  }

  const head = firstDouble === -1 ? text : text.slice(0, firstDouble);
  const tail = firstDouble === -1 ? "" : text.slice(firstDouble + 2);

  const parseSide = (side: string): number[] | null => {
    if (side === "") {
      return [];
    }
    const groups: number[] = [];
    const parts = side.split(":");

    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index];

      if (part.includes(".")) {
        if (index !== parts.length - 1) {
          return null;
        }
        const embedded = parseIPv4(part);
        if (embedded === null) {
          return null;
        }
        groups.push((embedded >>> 16) & 0xffff, embedded & 0xffff);
        continue;
      }

      if (!/^[0-9a-f]{1,4}$/.test(part)) {
        return null;
      }
      groups.push(parseInt(part, 16));
    }

    return groups;
  };

  const headGroups = parseSide(head);
  const tailGroups = parseSide(tail);
  if (headGroups === null || tailGroups === null) {
    return null;
  }

  if (firstDouble === -1) {
    return headGroups.length === 8 ? headGroups : null;
  }

  const known = headGroups.length + tailGroups.length;
  if (known > 7) {
    return null;
  }

  const fill = new Array<number>(8 - known).fill(0);
  const groups = [...headGroups, ...fill, ...tailGroups];
  return groups.length === 8 ? groups : null;
}

function isZero(groups: readonly number[], from: number, to: number): boolean {
  for (let index = from; index < to; index += 1) {
    if (groups[index] !== 0) {
      return false;
    }
  }
  return true;
}

/** Classify an IPv6 address that is already parsed to eight groups. */
export function classifyIPv6(groups: readonly number[]): AddressClass {
  if (groups.length !== 8) {
    return "invalid";
  }

  const g0 = groups[0];
  const g1 = groups[1];
  const g7 = groups[7];

  // Cloud metadata: fd00:ec2::254 (AWS IPv6 metadata endpoint).
  if (g0 === 0xfd00 && g1 === 0x0ec2 && isZero(groups, 2, 7) && g7 === 0x254) {
    return "cloud-metadata";
  }

  // IPv4-mapped: ::ffff:a.b.c.d
  if (isZero(groups, 0, 5) && groups[5] === 0xffff) {
    return classifyIPv4(((groups[6] << 16) | g7) >>> 0);
  }

  // NAT64: 64:ff9b::/96
  if (g0 === 0x64 && g1 === 0xff9b && isZero(groups, 2, 6)) {
    return classifyIPv4(((groups[6] << 16) | g7) >>> 0);
  }

  if (isZero(groups, 0, 8)) return "unspecified";
  if (isZero(groups, 0, 7) && g7 === 1) return "loopback";

  if ((g0 & 0xffc0) === 0xfe80) return "link-local";
  if ((g0 & 0xfe00) === 0xfc00) return "private";
  if ((g0 & 0xff00) === 0xff00) return "multicast";

  if (g0 === 0x2001 && g1 === 0x0db8) return "documentation";
  if (g0 === 0x2002) return "reserved";
  if (g0 === 0x0100 && isZero(groups, 1, 4)) return "reserved";

  return "public";
}

/**
 * Classify a host string.
 *
 * Returns "hostname" when the text is not an address literal, because a name
 * needs a DNS answer before Mapper can judge it (Section 25.4).
 */
export function classifyAddress(host: string): AddressClass | "hostname" {
  let candidate = host.trim().toLowerCase();

  if (candidate.startsWith("[") && candidate.endsWith("]")) {
    candidate = candidate.slice(1, -1);
  }
  if (candidate.endsWith(".") && !candidate.includes(":") && candidate.split(".").length > 2) {
    candidate = candidate.slice(0, -1);
  }

  if (candidate.includes(":")) {
    const groups = parseIPv6(candidate);
    return groups === null ? "invalid" : classifyIPv6(groups);
  }

  const value = parseIPv4(candidate);
  return value === null ? "hostname" : classifyIPv4(value);
}

/** Address classes that the local scope switch can allow. */
export function isLocalAddressClass(addressClass: AddressClass): boolean {
  return (
    addressClass === "private" ||
    addressClass === "loopback" ||
    addressClass === "link-local" ||
    addressClass === "carrier-grade-nat"
  );
}
