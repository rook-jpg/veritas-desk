// Where the JSON API lives.
//
// Leave it empty when Flask serves this page (the normal local setup), because
// the API is then on the same origin.
//
// GitHub Pages cannot run Python, so the live demo keeps this empty and does all
// the analysis in the browser. To use a deployed backend instead, set its origin:
//
//   window.VD_API_BASE = 'https://your-backend.example.com';
//
// The backend must list this page's origin in its CORS_ORIGINS environment
// variable, and run with CROSS_SITE_COOKIES=1 so the session cookie is accepted.
window.VD_API_BASE = '';
