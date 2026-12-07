import { Link } from "react-router-dom";
import { useAuth } from "../auth";
import { SiteFooter } from "../components/SiteFooter";
import { TopNav } from "../components/TopNav";
import { VerifyBanner } from "../components/VerifyBanner";
import { savedCrawls } from "../storage";

const OPTIONS = [
  {
    to: "/pubs",
    icon: "🍺",
    title: "Find a pub",
    text: "Every pub, bar and taproom in your town, with how far away they are.",
  },
  {
    to: "/crawls/new",
    icon: "🗺️",
    title: "Plan a crawl",
    text: "Pick your pubs, get the walking route and share it with the group.",
  },
  {
    to: "/community",
    icon: "🍻",
    title: "Community",
    text: "Crawls other people have made. Rate them, or copy one for your own night.",
  },
];

/** The front door: find a pub, plan a crawl, or browse the community. */
export function HomePage() {
  const { user } = useAuth();
  // Crawls made as a guest before accounts were required (only kept on this device).
  const deviceCrawls = user === null ? savedCrawls.list() : [];

  return (
    <main className="page narrow">
      <TopNav />
      <header className="hero">
        <div className="sign">
          <span className="sign-est">Est. tonight</span>
          <h1>Pint Route</h1>
          <span className="sign-sub">Pub crawls, properly planned</span>
        </div>
      </header>

      {user && !user.emailVerified && <VerifyBanner className="banner home-verify" />}

      <nav className="home-options" aria-label="What do you want to do?">
        {OPTIONS.map((o) => (
          <Link key={o.to} to={o.to} className="home-option">
            <span className="home-option-icon" aria-hidden>
              {o.icon}
            </span>
            <span className="home-option-text">
              <span className="home-option-title">{o.title}</span>
              <span className="home-option-sub">{o.text}</span>
            </span>
            <span className="chev" aria-hidden>
              ›
            </span>
          </Link>
        ))}
      </nav>

      {user && (
        <Link to="/account" className="crawl-link my-crawls-link">
          <span className="crawl-link-text">
            <span className="crawl-link-name">My crawls</span>
            <span className="crawl-link-detail">Edit, share, delete or make your crawls public</span>
          </span>
          <span className="chev" aria-hidden>
            ›
          </span>
        </Link>
      )}

      {deviceCrawls.length > 0 && (
        <section className="stack device-crawls">
          <h2 className="section-title">On this device</h2>
          <ul className="crawl-list">
            {deviceCrawls.map((c) => (
              <li key={c.slug}>
                <Link to={`/c/${c.slug}`} className="crawl-link">
                  <span className="crawl-link-name">{c.name}</span>
                  <span className="chev" aria-hidden>
                    ›
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="muted small">
            <Link to="/login">Log in</Link> or <Link to="/register">sign up</Link> to move these into an account, so you
            don't lose them.
          </p>
        </section>
      )}
      <SiteFooter />
    </main>
  );
}
