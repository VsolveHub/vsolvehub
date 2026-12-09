const PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=com.vsolvehub.customer";

/**
 * Download band for the customer app (design: scratch/mobile-app-section-preview.html).
 * Android is live; the App Store badge is a non-link until the iOS app ships.
 * Styles live in `app/globals.css` under the `vsh-` prefix.
 */
export function MobileAppSection() {
  return (
    <section className="vsh-app" aria-labelledby="app-title">
      <div className="vsh-app-inner">
        <div className="vsh-app-copy">
          <span className="vsh-kicker">V SOLVE HUB FOR MOBILE</span>
          <h2 id="app-title">Your home, in good hands.</h2>
          <p>Find trusted professionals, book in minutes and keep every service update close at hand.</p>
          <ul className="vsh-benefits" aria-label="App benefits">
            <li>Book in minutes</li>
            <li>Trusted professionals</li>
            <li>Updates at every step</li>
          </ul>
          <div className="vsh-stores" aria-label="Download the V Solve Hub app">
            <a
              className="vsh-store"
              href={PLAY_STORE_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Get V Solve Hub on Google Play"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M3.6 1.8c-.4.2-.6.7-.6 1.2v18c0 .5.2 1 .6 1.2L13.8 12 3.6 1.8Z" />
                <path fill="#34A853" d="m3.6 22.2 11.2-6.9-3.2-3.3-8 10.2Z" />
                <path fill="#FBBC04" d="m3.6 1.8 8 10.2 3.2-3.3L3.6 1.8Z" />
                <path fill="#EA4335" d="m14.8 8.7-2.3 3.3 2.3 3.3 5.4-3.1c1.1-.7 1.1-1.7 0-2.4l-5.4-3.1Z" />
              </svg>
              <span className="vsh-store-label"><strong>Google Play</strong><small>Available now</small></span>
              <span className="vsh-store-arrow" aria-hidden="true">↗</span>
            </a>
            <div className="vsh-store vsh-coming" role="group" aria-label="Apple App Store, coming soon">
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M16.37 12.3c.02 2.2 1.93 2.94 1.95 2.95-.02.05-.3 1.02-1 2.02-.6.86-1.23 1.72-2.22 1.74-.97.02-1.28-.56-2.4-.56-1.11 0-1.46.54-2.37.58-.95.04-1.67-.93-2.27-1.79-1.23-1.78-2.17-5.03-.9-7.23.63-1.09 1.75-1.78 2.97-1.8.93-.02 1.8.63 2.38.63.57 0 1.65-.78 2.78-.66.47.02 1.8.19 2.65 1.44-.07.05-1.58.92-1.57 2.68ZM14.55 6.98c.5-.6.84-1.43.75-2.26-.72.03-1.59.48-2.1 1.08-.46.53-.87 1.37-.76 2.18.8.06 1.61-.4 2.11-1Z" />
              </svg>
              <span className="vsh-store-label"><strong>App Store</strong><small>Coming soon</small></span>
            </div>
          </div>
          <p className="vsh-fineprint">Available for Android · iOS app coming soon</p>
        </div>

        <div className="vsh-visual" aria-hidden="true">
          <div className="vsh-halo" />
          <span className="vsh-spark one">✳</span>
          <span className="vsh-spark two">✦</span>
          <div className="vsh-float-card confirmed">
            <span className="vsh-float-icon">✓</span>
            <span className="vsh-float-copy"><strong>Your booking, all set</strong><small>The details, all in one place</small></span>
          </div>
          <div className="vsh-phone-float">
            <div className="vsh-phone">
              <div className="vsh-screen">
                <div className="vsh-notch" />
                <div className="vsh-mini-top"><span>9:41</span><span>● ● ▰</span></div>
                <div className="vsh-mini-brand"><span className="vsh-brand-mark">V</span> V Solve<span style={{ color: "#e7652e" }}>Hub</span></div>
                <div className="vsh-mini-greeting">Good morning 👋</div>
                <div className="vsh-mini-sub">What can we help with today?</div>
                <div className="vsh-mini-search">⌕ &nbsp; Search home services</div>
                <div className="vsh-mini-heading">Popular services</div>
                <div className="vsh-mini-grid">
                  <div className="vsh-mini-tile"><span>⌂</span><small>Cleaning</small></div>
                  <div className="vsh-mini-tile"><span>⌁</span><small>Repairs</small></div>
                  <div className="vsh-mini-tile"><span>✧</span><small>Electrical</small></div>
                </div>
                <div className="vsh-mini-banner"><small>Trusted professionals</small><strong>Great service starts<br />right at home.</strong></div>
              </div>
            </div>
          </div>
          <div className="vsh-float-card tracking">
            <span className="vsh-float-icon">↗</span>
            <span className="vsh-float-copy"><strong>Stay in the loop</strong><small>Updates when you need them</small></span>
          </div>
        </div>
      </div>
    </section>
  );
}
