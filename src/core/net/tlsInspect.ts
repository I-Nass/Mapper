/**
 * Read-only TLS / Certificate Inspector (Node only).
 */

import tls from "node:tls";

export interface TlsInspection {
  host: string;
  port: number;
  protocol: string | null;
  cipher: string | null;
  subject: string | null;
  issuer: string | null;
  validFrom: string | null;
  validTo: string | null;
  subjectAltNames: string | null;
  authorized: boolean;
}

export function inspectTls(host: string, port = 443, timeoutMs = 5000): Promise<TlsInspection> {
  return new Promise((resolve, reject) => {
    const socket = tls.connect(
      { host, port, servername: host, rejectUnauthorized: false },
      () => {
        const cert = socket.getPeerCertificate();
        const cipher = socket.getCipher();
        const protocol = socket.getProtocol();
        const result: TlsInspection = {
          host,
          port,
          protocol: protocol ?? null,
          cipher: cipher?.name ?? null,
          subject: typeof cert.subject?.CN === "string" ? cert.subject.CN : null,
          issuer: typeof cert.issuer?.O === "string" ? cert.issuer.O : typeof cert.issuer?.CN === "string" ? cert.issuer.CN : null,
          validFrom: cert.valid_from ?? null,
          validTo: cert.valid_to ?? null,
          subjectAltNames: cert.subjectaltname ?? null,
          authorized: socket.authorized,
        };
        socket.end();
        resolve(result);
      },
    );
    socket.setTimeout(timeoutMs, () => {
      socket.destroy();
      reject(new Error("TLS inspection timed out."));
    });
    socket.on("error", (err) => {
      reject(err);
    });
  });
}
