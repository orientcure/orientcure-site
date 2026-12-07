/* Orient Cure — push configuration.
   Public by design: a Firebase web API key and a VAPID public key are meant to
   be shipped to the browser. While projectId is empty the notification ask
   stays switched off and nothing else changes. */
window.OC_PUSH_CONFIG = {
  projectId: "",
  apiKey: "",
  vapid: "",
  collection: "subs"
};
