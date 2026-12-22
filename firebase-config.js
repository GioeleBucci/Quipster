// Firebase configuration for "WHO WROTE THAT?!"
//
// Firebase web configs are public by design — security is enforced by
// firestore.rules and Firebase App Check, NOT by hiding these values.
//
// Setup instructions:
// 1. Create a free Spark-plan project at https://console.firebase.google.com/
// 2. Register a Web app (</>) and paste your firebaseConfig values below.
// 3. Enable Authentication -> Sign-in method -> Anonymous.
// 4. Create a Cloud Firestore database (production mode) and publish firestore.rules.
// 5. (Recommended) Create a reCAPTCHA Enterprise site key and paste it below for App Check.
//    See README.md for step-by-step instructions.

export const firebaseConfig = {
  apiKey: "AIzaSyA-0-odwEyunwWJoyJlFLk_yE-JgPNktfg",
  authDomain: "jackboxlike-partygame.firebaseapp.com",
  projectId: "jackboxlike-partygame",
  storageBucket: "jackboxlike-partygame.firebasestorage.app",
  messagingSenderId: "887706910453",
  appId: "1:887706910453:web:c5571cbb64d112ffca8fbc"
};

// Optional until you enable App Check enforcement:
// Paste your reCAPTCHA Enterprise site key (from Google Cloud Console -> reCAPTCHA Enterprise).
// On localhost / 127.0.0.1, the app automatically enables Firebase's App Check debug token.
export const recaptchaEnterpriseSiteKey = "YOUR_RECAPTCHA_ENTERPRISE_SITE_KEY";
