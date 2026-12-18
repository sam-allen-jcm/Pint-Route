import { Link } from "react-router-dom";
import { LEGAL } from "../../legal/config";
import { LegalEmail, LegalLayout } from "./LegalLayout";

export function PrivacyPage() {
  const { operator, email, service, site } = LEGAL;
  return (
    <LegalLayout title="Privacy Policy">
      <p>
        This policy explains what personal data {service} ({site}) collects, why, who we share it with, how long we keep
        it, and the rights you have. We've tried to keep it plain and specific to what the app actually does.
      </p>

      <h2>1. Who we are</h2>
      <p>
        {service} is operated by <strong>{operator}</strong> ("we", "us"). We are the <strong>controller</strong> of
        your personal data under the UK General Data Protection Regulation (UK GDPR) and the Data Protection Act 2018.
        For any privacy question or request, email <LegalEmail email={email} />.
      </p>

      <h2>2. What we collect and why</h2>
      <table className="legal-table">
        <thead>
          <tr>
            <th>Data</th>
            <th>Why we use it</th>
            <th>Lawful basis</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <strong>Account details</strong>: your name, email address, password (stored only as a salted, one-way
              hash we can't reverse), your username, and whether and when you confirmed your email address
            </td>
            <td>
              To create and run your account, log you in, let you reset your password, and check your email address is
              real before your crawls can be shared (to keep spam off {service})
            </td>
            <td>Contract (providing the service you signed up for)</td>
          </tr>
          <tr>
            <td>
              <strong>Two-step login</strong> (only if you turn it on): the secret key your authenticator app shares
              with us, your one-time recovery codes (stored only as one-way hashes), and when you turned it on
            </td>
            <td>To check the codes when you log in, so a stolen password alone can't open your account</td>
            <td>Contract; legitimate interests (account security)</td>
          </tr>
          <tr>
            <td>
              <strong>Account status</strong>: whether your account is an admin (team) account, and whether and when it
              was suspended
            </td>
            <td>To control who can use the admin tools, and to stop suspended accounts logging in</td>
            <td>Legitimate interests (running and protecting the service)</td>
          </tr>
          <tr>
            <td>
              <strong>Reports</strong>: if you report a crawl, or tell us a pub has closed or changed, the crawl or pub,
              the reason you pick, any details you write and, if you're logged in, your account
            </td>
            <td>
              To review the report and act on it (for example, updating or removing a pub listing), and to spot misuse
              of the report button. We don't tell the crawl's creator, or the pub, who reported it
            </td>
            <td>Legitimate interests (keeping {service} safe, lawful and accurate)</td>
          </tr>
          <tr>
            <td>
              <strong>Admin activity log</strong>: a record of each change our team makes using the admin tools (who,
              what, when), which can include the username or account number affected
            </td>
            <td>Accountability and security: so changes to accounts, crawls and listings can be checked and undone</td>
            <td>Legitimate interests</td>
          </tr>
          <tr>
            <td>
              <strong>Agreement record</strong>: the date and version of the Terms and this policy you accepted
            </td>
            <td>To show what you agreed to</td>
            <td>Legitimate interests; legal obligation</td>
          </tr>
          <tr>
            <td>
              <strong>Your crawls</strong>: crawl names, the pubs you add (pubs from our pub guide, or Google Place IDs
              for places found on Google Maps), their order, the dates you tick them off, any notes, the country and
              town you choose, any start date and time, and any meeting point you choose: one of our pubs, or a spot you
              drop on the map (its map position and the name you give it). Older crawls may have a meeting point stored
              as a Google Place ID
            </td>
            <td>To provide the crawl planner, and to sync your crawls across your devices if you have an account</td>
            <td>Contract</td>
          </tr>
          <tr>
            <td>
              <strong>Your username and public crawls</strong>: your username (which you choose, or we generate), and
              which crawls you've made public and when
            </td>
            <td>
              To show your public crawls in the Community area with your username, so others can find, rate and copy
              them. Your name and email are never shown publicly
            </td>
            <td>Contract</td>
          </tr>
          <tr>
            <td>
              <strong>Ratings</strong>: the star rating (1 to 5) you give a public crawl, linked to your account, and
              when you gave or changed it
            </td>
            <td>
              To show each public crawl's average rating and number of ratings, to let you change your rating, and to
              stop people rating more than once. We never show who gave which rating, except that a public crawl's page
              shows when its creator has rated their own crawl, and with how many stars
            </td>
            <td>Contract; legitimate interests (keeping ratings fair)</td>
          </tr>
          <tr>
            <td>
              <strong>Login sessions</strong>: a random session identifier (stored only in hashed form) and its expiry
            </td>
            <td>To keep you logged in securely</td>
            <td>Contract; legitimate interests (security)</td>
          </tr>
          <tr>
            <td>
              <strong>Password reset requests</strong>: a hashed, single-use token and when it expires
            </td>
            <td>To let you reset a forgotten password</td>
            <td>Contract</td>
          </tr>
          <tr>
            <td>
              <strong>Email confirmation links</strong>: a hashed, single-use token and when it expires
            </td>
            <td>To confirm you own the email address you signed up with</td>
            <td>Contract; legitimate interests (preventing spam and abuse)</td>
          </tr>
          <tr>
            <td>
              <strong>Your location</strong>, only when you tap "near me" or "Show my location"
            </td>
            <td>
              <strong>"Near me"</strong>: to find pubs near you. When adding pubs to a crawl, it's sent to our server
              and Google to run that search and isn't stored against you (a rounded version may be cached for up to 5
              minutes to speed up repeat searches). In the pub directory ("Use my location"), a rounded version is sent
              only to our server, to find the nearest town in our own list of venues, and isn't stored.
              <br />
              <strong>"Show distances"</strong>: on a town's list of pubs, how far away each one is gets worked out on
              your device. Your location isn't sent to us.
              <br />
              <strong>"Show my location"</strong>: to show you as a dot on the map, updating as you walk while the page
              is open. Your exact location stays on your device and is never sent to us. When the map follows you, the
              map provider (Google on crawls that include a Google Maps place, OpenFreeMap on other crawls and on pub
              maps) loads map images for the area around you, as it does for any part of the map you view. On the{" "}
              <strong>pub map</strong>, the edges of the area on screen are sent to our server to load the pubs in it,
              so when the map is centred on you, that area is roughly where you are. It's used only to answer that
              request and isn't stored. Tap the button again to stop.
            </td>
            <td>Consent (your browser asks permission first; you can say no)</td>
          </tr>
          <tr>
            <td>
              <strong>Technical data</strong>: IP address, browser and device details, and request logs
            </td>
            <td>
              To run, secure and debug the service, including limiting repeated login attempts to protect accounts, and
              limiting how often searches can be run and crawls created, to stop automated abuse
            </td>
            <td>Legitimate interests (security and keeping the service working)</td>
          </tr>
          <tr>
            <td>
              <strong>Usage statistics</strong>: anonymous daily counts of actions in the app (for example "12 crawls
              created today", or how many crawls were created per country), and how many times each crawl has been
              opened through its share link
            </td>
            <td>
              To understand how {service} is used and improve it. These counts aren't linked to you, your account, your
              IP address or a particular crawl, except the share-link count stored on the crawl itself
            </td>
            <td>Legitimate interests (improving the service)</td>
          </tr>
          <tr>
            <td>
              <strong>Website analytics</strong>: pages visited, the site you came from, your browser, device type and
              approximate country
            </td>
            <td>
              To see how many people visit and how fast the site loads, using Cloudflare Web Analytics. It doesn't use
              cookies, doesn't track you across other sites, and doesn't build a profile of you
            </td>
            <td>Legitimate interests (improving the service)</td>
          </tr>
          <tr>
            <td>
              <strong>Cookie choices</strong>
            </td>
            <td>To remember which cookies you've allowed</td>
            <td>Legal obligation; legitimate interests</td>
          </tr>
          <tr>
            <td>
              <strong>Emails you send us</strong>
            </td>
            <td>To answer your questions and requests</td>
            <td>Legitimate interests</td>
          </tr>
        </tbody>
      </table>
      <p>
        You need a free account to create a crawl. You don't need one to view a crawl someone has shared with you, and
        we don't know who you are when you do. Crawls created without an account before accounts were required stay
        linked to a private edit link stored in the browser that created them, not to anyone's identity.
      </p>
      <p>
        We do <strong>not</strong> sell your personal data, use it for advertising, or make decisions about you based
        solely on automated processing.
      </p>

      <h2>3. Crawls you share or make public</h2>
      <p>
        Every crawl has a share link. It only starts working once the account that created the crawl has confirmed its
        email address; until then, only people who can edit the crawl can open it. After that,{" "}
        <strong>anyone with the link can see the crawl</strong>, including its name, the meeting point, the start date
        and time, the pubs on it, which ones have been ticked off and when, and any notes. Don't put anything in a crawl
        you wouldn't want the people you share it with to see. That includes a meeting point you drop on the map: its
        name and exact position are shown to everyone who can see the crawl, so don't use your home unless you're happy
        for them to know where it is. Anyone with the private edit link can change the crawl, so only share that with
        people you trust.
      </p>
      <p>
        Crawls are private unless you <strong>make one public</strong>. A public crawl is listed in the Community area
        for <strong>anyone</strong> to see, with or without an account, and can be found by its name, country and town.
        It shows the crawl's name, town, meeting point and pubs, its average rating, and your <strong>username</strong>{" "}
        (not your name or email). Your notes, ticked-off pubs and visit dates are hidden from everyone who can't edit
        the crawl, including people you've sent the share link to, because they could show where you were and when.
        Other users can <strong>copy</strong> a public crawl's route (its pubs, their order, town and meeting point)
        into their own account; those copies are theirs and stay if you later make your crawl private, delete it or
        delete your account. You can make a crawl private again at any time.
      </p>
      <p>
        Pub lists can show how many crawls a pub has been added to (for example "On 3 crawls"). That's a total across
        all crawls, public and private; it never shows whose crawls they are or anything else about them.
      </p>
      <p>
        When you paste a crawl's link into a messaging app or social network (for example WhatsApp, iMessage or Slack),
        that service fetches a <strong>link preview</strong> from us showing the crawl's name, its town, how many pubs
        it has and its date and start time. That preview is visible to everyone in the conversation, and the service
        handles it under its own privacy policy.
      </p>

      <h3>Our team and moderation</h3>
      <p>
        A small number of people who run {service} have <strong>admin access</strong>. They can see account details
        (including email addresses), crawls and reports so they can run the service, answer requests and deal with
        problems. They can correct pub listings, confirm an email address by hand, change a username that breaks our
        Terms, log an account out, suspend or delete an account, and make a crawl private or delete it. Every one of
        these actions is recorded in the admin activity log. Admin access is protected by two-step login.
      </p>

      <h3>Pub listings</h3>
      <p>
        Our pub directory is made from the Food Standards Agency's public food hygiene rating data (business name,
        address, location and hygiene rating), which is published under the Open Government Licence. Venues it doesn't
        list (for example pubs that don't serve food) come from Overture Maps Foundation's open places data (business
        name, address, location and type). Both are checked against Google Maps to confirm which venues are pubs, bars,
        taprooms or nightclubs, and by our team before they're published. These are business listings, not
        data about our users. If you run a venue and its listing includes your own personal details (for example, if
        your business is listed under your name), you can ask us to correct or remove them at{" "}
        <LegalEmail email={email} />.
      </p>
      <p>
        <strong>Venue photos</strong> are taken by the {service} team and stored with Cloudflare (our hosting provider).
        We photograph the venue, not the people in it, and avoid photos where anyone can be recognised. Location and
        camera details are removed from each photo before it's uploaded. If you think you can be recognised in one of
        our photos, email <LegalEmail email={email} /> and we'll remove it; copies already saved by browsers and
        Cloudflare's cache expire within a day.
      </p>

      <h2>4. Who we share data with</h2>
      <p>
        We use these service providers ("processors") to run {service}. They may only use your data to provide their
        service to us:
      </p>
      <ul>
        <li>
          <strong>Cloudflare, Inc.</strong>: hosting, our database (Cloudflare D1), security, request logs and
          cookieless website analytics (Cloudflare Web Analytics). All traffic to the site passes through Cloudflare.{" "}
          <a href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noreferrer">
            Privacy policy
          </a>
        </li>
        <li>
          <strong>Google LLC (Google Maps Platform)</strong>: searching for places that aren't in our pub guide yet,
          details of those places, opening hours, and the map and walking routes on crawls that include a place from
          Google Maps. Those searches (and your location, if you tap "near me" and our guide has nothing nearby) are
          sent to Google. When you view such a crawl's map, your browser connects to Google directly, so Google receives
          your IP address. Searching our own pub guide doesn't involve Google. If you tap <strong>Directions</strong>,
          Google Maps opens with the two places for that walk; anything Google Maps then does (such as using your
          location to guide you) is between you and Google. Google's use of this data is governed by the{" "}
          <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">
            Google Privacy Policy
          </a>
          .
        </li>
        <li>
          <strong>OpenFreeMap</strong>: the map images on pub pages, the pub map, and crawls made of pubs from our pub
          guide (and the map for dropping a meeting point), made from OpenStreetMap data. Your browser downloads them
          directly from OpenFreeMap's servers, so OpenFreeMap receives your IP address and the area of the map you're
          looking at, as any website you load images from would. We don't send it anything else about you, it doesn't
          set cookies, and your location (if you tap "Show my location") stays on your device.{" "}
          <a href="https://openfreemap.org" target="_blank" rel="noreferrer">
            openfreemap.org
          </a>
        </li>
        <li>
          <strong>HeiGIT gGmbH (openrouteservice)</strong>, Heidelberg, Germany: walking routes and times between the
          stops of crawls made of pubs from our pub guide. Our server sends it only map positions (of the pubs, and of a
          meeting point you dropped on the map), never anything about you, and your browser doesn't connect to it. We
          save each route between two points and reuse it, so the same walk isn't asked for again.{" "}
          <a href="https://openrouteservice.org" target="_blank" rel="noreferrer">
            openrouteservice.org
          </a>
        </li>
        <li>
          <strong>Resend, Inc.</strong>: sends our emails, such as email confirmation and password reset links, and
          security notices when your password or email is changed or your account is deleted, so it receives your email
          address and the email's content.{" "}
          <a href="https://resend.com/legal/privacy-policy" target="_blank" rel="noreferrer">
            Privacy policy
          </a>
        </li>
        <li>
          <strong>CookieYes Limited</strong>: shows the cookie banner and records your cookie choices.{" "}
          <a href="https://www.cookieyes.com/privacy-policy/" target="_blank" rel="noreferrer">
            Privacy policy
          </a>
        </li>
      </ul>
      <p>
        We may also disclose data if the law requires it, to protect people's safety, or to defend legal claims. If{" "}
        {service} is ever sold or transferred, your data may pass to the new operator, who must keep honouring this
        policy.
      </p>

      <h2>5. International transfers</h2>
      <p>
        Some of these providers process data outside the UK, including in the United States. Where they do, we rely on
        UK-approved safeguards: the UK Extension to the EU–US Data Privacy Framework where the provider is certified, or
        the UK International Data Transfer Agreement or Addendum to the EU Standard Contractual Clauses. HeiGIT
        (openrouteservice) is in Germany, which the UK recognises as protecting personal data adequately.
      </p>

      <h2>6. How long we keep it</h2>
      <ul>
        <li>
          <strong>Account details</strong>: until you delete your account (in My account) or ask us to. Deleting your
          account removes your details, crawls and ratings from our database straight away. Our database provider keeps
          automatic recovery backups for up to 30 days, after which the data is gone for good.
        </li>
        <li>
          <strong>Ratings</strong>: until you remove them, the crawl is deleted, or you delete your account.
        </li>
        <li>
          <strong>Crawls</strong>: until they're deleted by you (or by anyone with the edit link). Crawls in a deleted
          account are deleted with it. We may delete crawls that haven't been used for a long time.
        </li>
        <li>
          <strong>Saved walking routes</strong>: the route between two points (just map positions and the walk between
          them, not linked to any crawl or person) is kept for up to 120 days, so it can be reused, then deleted.
        </li>
        <li>
          <strong>Login sessions</strong>: 30 days, or until you log out or reset your password.
        </li>
        <li>
          <strong>Two-step login</strong>: the key and recovery codes are kept until you turn two-step login off or
          delete your account; each recovery code is deleted once used. A login waiting for its code expires after 10
          minutes.
        </li>
        <li>
          <strong>Reports</strong>: until we've dealt with them, then deleted 12 months after they're resolved. If you
          delete your account, any reports you made are kept for that time without the link to your account.
        </li>
        <li>
          <strong>Admin activity log</strong>: 2 years.
        </li>
        <li>
          <strong>Venue photos</strong>: until we replace or remove them, or straight away if someone recognisable in
          one asks us to.
        </li>
        <li>
          <strong>Suspended accounts</strong>: kept, with their crawls private, until we or the account holder delete
          them, so the suspension can be reviewed or lifted.
        </li>
        <li>
          <strong>Password reset links</strong>: valid for 1 hour, and deleted once used or replaced.
        </li>
        <li>
          <strong>Email confirmation links</strong>: valid for 3 days, and deleted once your email is confirmed or a new
          link is sent.
        </li>
        <li>
          <strong>Usage statistics</strong>: the anonymous daily counts are kept for as long as they're useful, because
          they can't identify anyone.
        </li>
        <li>
          <strong>Server and security logs</strong>: kept for a short period (typically up to 30 days), unless we need
          them to investigate a security problem.
        </li>
        <li>
          <strong>Emails to us</strong>: as long as needed to deal with your request, and then for up to 2 years in case
          of follow-up.
        </li>
      </ul>

      <h2>7. Cookies and storage on your device</h2>
      <p>
        We use a small number of cookies and browser storage, mostly to keep you logged in and remember your crawls. See
        our <Link to="/cookies">Cookie Policy</Link> for the full list and how to change your choices.
      </p>

      <h2>8. Keeping your data safe</h2>
      <p>
        Everything is sent over encrypted HTTPS. Passwords are stored only as salted, slow one-way hashes. Session and
        reset tokens are stored only in hashed form. You can turn on two-step login (codes from an authenticator app) in
        My account. Repeated login attempts, codes, reports, searches and crawl creation are rate-limited. No system is
        perfectly secure, but if a breach puts your rights at risk we'll tell you and the Information Commissioner's
        Office as the law requires.
      </p>

      <h2>9. Your rights</h2>
      <p>Under UK data protection law you have the right to:</p>
      <ul>
        <li>access the personal data we hold about you and get a copy of it</li>
        <li>have inaccurate data corrected</li>
        <li>have your data deleted</li>
        <li>restrict or object to how we use it, including where we rely on legitimate interests</li>
        <li>receive your data in a portable format</li>
        <li>withdraw consent at any time, where we rely on consent (e.g. location or optional cookies)</li>
      </ul>
      <p>
        You can <strong>download your data</strong>, correct your name, username and email, and{" "}
        <strong>delete your account</strong> yourself, in <strong>My account</strong>. To use any of these rights in
        another way, email <LegalEmail email={email} /> from the email address on your account. We'll respond within one
        month. It's free, unless a request is clearly unfounded or excessive.
      </p>
      <p>
        If you're unhappy with how we've handled your data, please tell us first so we can try to put it right. You also
        have the right to complain to the{" "}
        <a href="https://ico.org.uk/make-a-complaint/" target="_blank" rel="noreferrer">
          Information Commissioner's Office (ICO)
        </a>
        , the UK data protection regulator, on 0303 123 1113.
      </p>

      <h2>10. Age</h2>
      <p>
        {service} is only for people who are of legal drinking age where they live (18 in the UK). We don't knowingly
        collect data from anyone younger. If you think someone underage has given us their data, contact us and we'll
        delete it.
      </p>

      <h2>11. Changes to this policy</h2>
      <p>
        We'll update this policy when the app or the services we use change. The date at the top shows the latest
        version. If we make significant changes, we'll let account holders know, for example by email or in the app.
      </p>

      <h2>12. Contact</h2>
      <p>
        {operator}, operator of {service}. Email: <LegalEmail email={email} />
      </p>
    </LegalLayout>
  );
}
