export interface Config {
  omega: {
    /**
     * Base URL of omega's control-plane API, for example https://omega.example:8080.
     * @visibility backend
     */
    baseUrl: string;
    /**
     * The trust domain omega runs with (`omega server --trust-domain`).
     * Defaults to omega.local.
     * @visibility backend
     */
    trustDomain?: string;
    /**
     * TLS material for an https baseUrl. Files are read on every request,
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
     * Send the Cedar text of each applicable policy to the browser.
     * Defaults to false: omega shows policy text only to root admins and
     * decision recorders, and anyone who can see the entity would see it.
     * @visibility backend
     */
    exposePolicyText?: boolean;
    /**
     * Timeout for each request to omega, in milliseconds. Defaults to 10000.
     * @visibility backend
     */
    timeoutMs?: number;
  };
}
