/* Orient Cure — push configuration.
   Public by design: a Firebase web API key and a VAPID public key are meant to
   be shipped to the browser. While projectId is empty the notification ask
   stays switched off and nothing else changes. */
/* Also published onto the service worker global (self), which has no window:
   sw.js reads it to re-subscribe when the browser rotates a subscription. */
var OC_GLOBAL = (typeof window !== "undefined") ? window : self;
OC_GLOBAL.OC_PUSH_CONFIG = {
  projectId: "orient-cure-97333",
  apiKey: "AIzaSyA-0rBoT0PoOE2qcgmddPjQ3_u4tZ2Koi0",
  vapid: "BFEWNsKu5ek36N2pXsnKjg82UQktdFzF6mKAej1M3WiPY5eugDIxlWWDJsMCve7okai45Qo0M9IXrz8u3eGCtI8",
  collection: "subs"
};
