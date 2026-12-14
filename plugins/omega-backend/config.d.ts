export interface Config {
  omega: {
    /**
     * Base URL of omega's control-plane API, for example https://omega.example:8080.
     * @visibility backend
     */
    baseUrl: string;
    /**
     * TLS material for an https baseUrl. The backend reads omega's policy
     * bundle, which needs omega --require-auth and this certificate's SPIFFE
     * ID listed with --decision-recorder. Files are read on every request,
     * so a rotated client SVID is picked up without a restart.
     */
    tls?: {
      /**
       * PEM bundle that verifies omega's server certificate.
       * @visibility backend
       */
      caFile?: string;
      /**
       * PEM client certificate (an X.509-SVID) the backend presents.
       * @visibility backend
       */
      certFile?: string;
      /**
       * PEM private key for certFile.
       * @visibility secret
       */
      keyFile?: string;
    };
    /**
     * Send the Cedar text, action and resource scopes of each applicable
     * policy, and parser messages, to the browser. Defaults to false: omega
     * shows them only to root admins and decision recorders, and anyone who
     * may read an entity's omega status would see them.
     * @visibility backend
     */
    exposePolicyText?: boolean;
    /**
     * Honour the omega annotations only on entities whose
     * backstage.io/managed-by-origin-location starts with one of these
     * prefixes, for example url:https://github.com/my-org/. Unset: any origin.
     * @visibility backend
     */
    allowedOriginLocations?: string[];
    /**
     * How long a policy bundle is reused before it is revalidated with
     * If-None-Match, in milliseconds. Defaults to 5000.
     * @visibility backend
     */
    cacheTtlMs?: number;
    /**
     * Deadline for each request to omega, in milliseconds. Defaults to 10000.
     * @visibility backend
     */
    timeoutMs?: number;
  };
}
