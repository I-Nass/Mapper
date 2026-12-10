/**
 * Test DNS server (Section 25.10, Phase 6).
 *
 * A small UDP server on 127.0.0.1. It answers one A record for each name that
 * the test gives it, and NXDOMAIN for every other name. The tests use it to
 * prove that a public-looking name with a private answer is blocked.
 */

import { createSocket, type Socket } from "node:dgram";

export interface DnsRecord {
  name: string;
  address: string;
  ttl?: number;
}

export interface TestDnsServer {
  port: number;
  /** Names that the server received, in order. */
  queries: string[];
  close: () => Promise<void>;
}

const TYPE_A = 1;
const CLASS_IN = 1;

function normalizeName(name: string): string {
  return name.toLowerCase().replace(/\.$/, "");
}

function encodeName(name: string): Buffer {
  const parts = normalizeName(name).split(".").filter((part) => part !== "");
  const buffers = parts.map((part) => {
    const label = Buffer.from(part, "ascii");
    return Buffer.concat([Buffer.from([label.length]), label]);
  });
  return Buffer.concat([...buffers, Buffer.from([0])]);
}

function readName(message: Buffer, offset: number): { name: string; next: number } | null {
  const labels: string[] = [];
  let cursor = offset;
  let jumps = 0;
  let next = -1;

  while (cursor < message.length) {
    const length = message[cursor];

    if (length === 0) {
      if (next === -1) {
        next = cursor + 1;
      }
      break;
    }

    if ((length & 0xc0) === 0xc0) {
      if (cursor + 1 >= message.length) {
        return null;
      }
      if (next === -1) {
        next = cursor + 2;
      }
      cursor = ((length & 0x3f) << 8) | message[cursor + 1];
      jumps += 1;
      if (jumps > 8) {
        return null;
      }
      continue;
    }

    if (cursor + 1 + length > message.length) {
      return null;
    }
    labels.push(message.toString("ascii", cursor + 1, cursor + 1 + length));
    cursor += 1 + length;
  }

  if (next === -1) {
    return null;
  }

  return { name: labels.join("."), next };
}

function ipv4Bytes(address: string): Buffer {
  const parts = address.split(".").map(Number);
  return Buffer.from(parts);
}

export async function startTestDnsServer(records: readonly DnsRecord[]): Promise<TestDnsServer> {
  const socket: Socket = createSocket("udp4");
  const queries: string[] = [];
  const byName = new Map(records.map((record) => [normalizeName(record.name), record]));

  socket.on("message", (message, remote) => {
    if (message.length < 12) {
      return;
    }

    const id = message.readUInt16BE(0);
    const question = readName(message, 12);

    if (question === null) {
      return;
    }

    queries.push(question.name);

    const questionEnd = question.next + 4; // qtype and qclass
    const questionSection = message.subarray(12, questionEnd);
    const record = byName.get(normalizeName(question.name));

    const header = Buffer.alloc(12);
    header.writeUInt16BE(id, 0);
    // Response, recursion available, plus NXDOMAIN (3) when the name is unknown.
    header.writeUInt16BE(record === undefined ? 0x8183 : 0x8180, 2);
    header.writeUInt16BE(1, 4);
    header.writeUInt16BE(record === undefined ? 0 : 1, 6);

    if (record === undefined) {
      socket.send(Buffer.concat([header, questionSection]), remote.port, remote.address);
      return;
    }

    const answer = Buffer.alloc(16);
    answer.writeUInt16BE(0xc00c, 0); // pointer to the question name
    answer.writeUInt16BE(TYPE_A, 2);
    answer.writeUInt16BE(CLASS_IN, 4);
    answer.writeUInt32BE(record.ttl ?? 60, 6);
    answer.writeUInt16BE(4, 10);
    ipv4Bytes(record.address).copy(answer, 12);

    socket.send(Buffer.concat([header, questionSection, answer]), remote.port, remote.address);
  });

  await new Promise<void>((resolve, reject) => {
    socket.once("error", reject);
    socket.bind(0, "127.0.0.1", () => {
      socket.off("error", reject);
      resolve();
    });
  });

  const port = socket.address().port;

  return {
    port,
    queries,
    close: () => new Promise<void>((resolve) => socket.close(() => resolve())),
  };
}

/** Ask the server one A question, as a resolver would. */
export async function queryDns(port: number, name: string, timeoutMs = 1000): Promise<string | null> {
  const socket = createSocket("udp4");
  const id = Math.floor(Math.random() * 0xffff);

  const question = Buffer.concat([
    encodeName(name),
    Buffer.from([0, TYPE_A, 0, CLASS_IN]),
  ]);

  const header = Buffer.alloc(12);
  header.writeUInt16BE(id, 0);
  header.writeUInt16BE(0x0100, 2); // standard query
  header.writeUInt16BE(1, 4);

  const query = Buffer.concat([header, question]);

  return new Promise<string | null>((resolve) => {
    const timer = setTimeout(() => {
      socket.close();
      resolve(null);
    }, timeoutMs);

    socket.once("message", (message) => {
      clearTimeout(timer);
      socket.close();

      if (message.length < 12 || message.readUInt16BE(0) !== id) {
        resolve(null);
        return;
      }

      const answerCount = message.readUInt16BE(6);
      if (answerCount === 0) {
        resolve(null);
        return;
      }

      const question = readName(message, 12);
      if (question === null) {
        resolve(null);
        return;
      }

      // Skip the question name, then its type and class.
      let offset = question.next + 4;

      for (let index = 0; index < answerCount; index += 1) {
        const parsed = readName(message, offset);
        if (parsed === null) {
          resolve(null);
          return;
        }
        offset = parsed.next;

        if (offset + 10 > message.length) {
          resolve(null);
          return;
        }

        const type = message.readUInt16BE(offset);
        const length = message.readUInt16BE(offset + 8);
        offset += 10;

        if (type === TYPE_A && length === 4 && offset + 4 <= message.length) {
          resolve(Array.from(message.subarray(offset, offset + 4)).join("."));
          return;
        }

        offset += length;
      }

      resolve(null);
    });

    socket.send(query, port, "127.0.0.1");
  });
}
