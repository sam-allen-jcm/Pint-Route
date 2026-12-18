import { Link } from "react-router-dom";
import { LEGAL } from "../../legal/config";
import { LegalEmail, LegalLayout } from "./LegalLayout";

export function TermsPage() {
  const { operator, email, service, site, governingLaw } = LEGAL;
  return (
    <LegalLayout title="Terms of Use">
      <p>
        These terms apply to your use of {service} at {site} (the "service"), which is operated by{" "}
        <strong>{operator}</strong> ("we", "us"). By using the service, with or without an account, you agree to these
        terms. If you don't agree, please don't use it. Our <Link to="/privacy">Privacy Policy</Link> and{" "}
        <Link to="/cookies">Cookie Policy</Link> explain how we handle your data.
      </p>

      <h2>1. Who can use Pint Route</h2>
      <p>
        You must be <strong>of legal drinking age in the country where you live</strong> (18 in the UK) to use {service}
        . By using it, you confirm that you are.
      </p>

      <h2>2. What Pint Route is (and isn't)</h2>
      <p>
        {service} is a free tool for planning pub crawls: finding venues, putting them in order, seeing walking routes
        and ticking them off. We don't sell alcohol, run any venue, or organise events, and we're not responsible for
        the venues you choose or what happens at them.
      </p>
      <p>
        Venue information (names, addresses, opening hours, whether a venue is open) comes from Google and other
        sources, and may be out of date or wrong. Always check with the venue before relying on it.
      </p>
      <p>
        Photos on pub pages are taken by {service} and belong to us (or are used with permission). Please don't copy or
        reuse them without asking us first. A photo shows a venue at the time it was taken and may not reflect how it
        looks now.
      </p>
      <p>
        Our pub directory lists venues from the Food Standards Agency's food hygiene rating data, which contains public
        sector information licensed under the{" "}
        <a
          href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"
          target="_blank"
          rel="noreferrer"
        >
          Open Government Licence v3.0
        </a>
        , including each venue's food hygiene rating. Venues the Food Standards Agency doesn't list come from{" "}
        <a href="https://overturemaps.org" target="_blank" rel="noreferrer">
          Overture Maps Foundation
        </a>{" "}
        open places data (which includes data from Meta, Microsoft, Foursquare and others), used under the{" "}
        <a href="https://cdla.dev/permissive-2-0/" target="_blank" rel="noreferrer">
          Community Data License Agreement – Permissive 2.0
        </a>
        ,{" "}
        <a href="https://www.apache.org/licenses/LICENSE-2.0" target="_blank" rel="noreferrer">
          Apache License 2.0
        </a>{" "}
        and CC0. We use Google Maps to check which venues are pubs, bars, taprooms or nightclubs, and our team checks and
        may correct listings by hand. How we describe a venue is our best judgement and may
        be wrong. A listing doesn't mean the venue endorses {service}, or that we endorse it. If a listing is wrong,
        tell us at <LegalEmail email={email} />.
      </p>
      <p>
        The food hygiene rating images on pub pages are the Food Standards Agency's official images, shown unaltered
        and owned by the FSA. Showing them doesn't mean the FSA endorses {service} or any venue. A rating reflects the
        standards the local council found on the day of inspection. We refresh ratings from the FSA's data about once a
        month, so the rating we show may not be the latest: each pub page says when we last checked and links to the
        current rating on the FSA's site.
      </p>

      <h2>3. Drink responsibly and stay safe</h2>
      <ul>
        <li>
          You are responsible for your own drinking, behaviour and safety. Please drink responsibly, know your limits,
          and never drink and drive. For advice, visit{" "}
          <a href="https://www.drinkaware.co.uk" target="_blank" rel="noreferrer">
            drinkaware.co.uk
          </a>
          .
        </li>
        <li>Venues can refuse entry or service, and may ask for ID.</li>
        <li>
          Walking routes, times and distances, and estimated arrival times (and whether a venue will be open then), are{" "}
          <strong>estimates only</strong>. For stops very close together, we may show a direct line instead of the
          official route. Routes may not reflect road conditions, closures, accessibility or safety. Use your own
          judgement, follow the law and road signs, and <strong>use proper crossings</strong>.
        </li>
        <li>Plan how you'll get home safely before you set out.</li>
      </ul>

      <h2>4. Your account</h2>
      <p>
        You can view crawls that people share with you without an account, but you need a free account to create a
        crawl. Give us accurate details, including an email address you can receive mail at, and keep your password
        secret: you're responsible for what happens under your account. Your crawls can only be shared with others once
        you've confirmed your email address using the link we send you. Tell us straight away at{" "}
        <LegalEmail email={email} /> if you think someone else has accessed it. You can delete your account at any time
        from <strong>My account</strong>.
      </p>
      <p>
        You can also turn on <strong>two-step login</strong>. If you do, keep your recovery codes safe: if you lose both
        your phone and your codes, we may need to check it's really you before we can turn it off, and we may not be
        able to.
      </p>
      <p>
        Your <strong>username</strong> is public: it's shown on any crawl you make public. If you don't choose one, we
        pick one for you, and you can change it in My account. Don't choose a username that is offensive, misleading,
        impersonates someone else (including {service} or a pub), or infringes anyone's rights. We may change or remove
        a username that breaks this rule.
      </p>

      <h2>5. Your crawls and content</h2>
      <ul>
        <li>
          You own what you write in the service (such as crawl names and notes). You give us permission to store,
          display and share it as needed to run the service, for example showing it to people you share a crawl with.
        </li>
        <li>
          <strong>Share links are public to anyone who has them.</strong> Anyone with a crawl's private edit link can
          change or delete that crawl. Only share links with people you trust.
        </li>
        <li>
          Don't add content that is unlawful, harmful, threatening, abusive, hateful, defamatory, obscene, infringes
          anyone's rights, or contains other people's personal information without permission.
        </li>
        <li>
          Don't use crawl names or notes to advertise, spam or post web links. Links aren't allowed in names or notes.
        </li>
        <li>We may remove content, or crawls, that break these terms.</li>
      </ul>

      <h2>5a. Public crawls, the Community and ratings</h2>
      <ul>
        <li>
          Crawls are private unless you choose to <strong>make one public</strong>. A public crawl is listed in the
          Community area, where anyone (with or without an account) can see its name, town, meeting point and pubs, with
          your username. Your notes and ticked-off pubs aren't shown to people who can't edit it. You can make it
          private again at any time.
        </li>
        <li>
          By making a crawl public you allow other users to view it, rate it and <strong>copy its route</strong> (the
          pubs, their order, the town and meeting point) into their own accounts. Copies belong to the people who made
          them and aren't affected if you later change, make private or delete your crawl, or delete your account.
        </li>
        <li>
          Logged-in users with a confirmed email can give a public crawl a <strong>1 to 5 star rating</strong>, one per
          account, and change or remove it. You can rate your own crawls too; when the creator has, the crawl's page
          says the average includes their rating. Rate honestly: don't use extra accounts, swap ratings or pay or ask
          others to rate, to push a crawl up or down. Ratings are people's opinions, not ours.
        </li>
        <li>
          We decide what appears in the Community and how it's ordered. We may remove a crawl from the Community, or
          remove ratings, that break these terms or that we reasonably think are misleading or inappropriate. To report
          a crawl, public or shared with you, use its Report link or email <LegalEmail email={email} />.
        </li>
        <li>
          Pubs on public crawls are suggestions from other users. We don't check or endorse them, and their details come
          from our pub guide or from Google Maps.
        </li>
      </ul>

      <h2>6. Acceptable use</h2>
      <p>You agree not to:</p>
      <ul>
        <li>use the service for anything unlawful, or to encourage underage or irresponsible drinking</li>
        <li>
          scrape, copy or harvest data from the service, or use it to build a database or competing service, including
          extracting Google Maps content
        </li>
        <li>
          overload, attack, probe or interfere with the service, try to get around its security or rate limits, or
          access accounts or crawls you're not entitled to
        </li>
        <li>use automated tools to access the service, except a normal web browser</li>
        <li>reverse engineer the service, except where the law allows</li>
        <li>impersonate anyone, or use the service to harass anyone</li>
        <li>make reports you know are false, or use the Report button to harass someone</li>
      </ul>

      <h2>7. Google Maps</h2>
      <p>
        {service} uses Google Maps Platform to search for places that aren't in our pub guide, for opening hours, and
        for the maps and walking routes of crawls that include a place from Google Maps. By using these features you
        also agree to the{" "}
        <a href="https://maps.google.com/help/terms_maps/" target="_blank" rel="noreferrer">
          Google Maps/Google Earth Additional Terms of Service
        </a>{" "}
        (including the{" "}
        <a href="https://policies.google.com/terms" target="_blank" rel="noreferrer">
          Google Terms of Service
        </a>
        ), and Google's use of data is covered by the{" "}
        <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">
          Google Privacy Policy
        </a>
        .
      </p>

      <p>
        Other maps (pub pages, the pub map, and crawls made of pubs from our pub guide) use OpenStreetMap data, ©
        OpenStreetMap contributors, shown by OpenFreeMap. Walking routes on those crawls come from openrouteservice.org
        by HeiGIT. If a route can't be found, we show a straight line as a rough guide.
      </p>

      <h2>8. Our service</h2>
      <p>
        {service} is provided free of charge. We work to keep it running and accurate, but we can't promise it will
        always be available, uninterrupted, error-free or secure. We may change, suspend or withdraw any part of it.
        We'll try to give reasonable notice of significant changes where we can.
      </p>
      <p>
        The {service} name, design and software belong to us or our licensors. Apart from using the service as intended,
        these terms don't give you any rights in them.
      </p>

      <h2>9. Our responsibility to you</h2>
      <p>
        Nothing in these terms limits or excludes our liability for death or personal injury caused by our negligence,
        for fraud or fraudulent misrepresentation, or for anything else that can't be limited or excluded by law. Nor do
        they affect your legal rights as a consumer.
      </p>
      <p>Subject to that:</p>
      <ul>
        <li>
          We're not responsible for venues or third parties, or for anything that happens on a pub crawl, including what
          you drink, how you get around, or how you behave.
        </li>
        <li>
          We're not responsible for losses caused by inaccurate venue, opening-hours or route information, as long as
          we've used reasonable care and skill.
        </li>
        <li>
          We're only responsible for losses that were a foreseeable result of us breaking these terms or failing to use
          reasonable care and skill. The service is for domestic and private use, so we're not liable for business
          losses.
        </li>
        <li>Because the service is free, our total liability to you for any claim is limited to £100.</li>
      </ul>

      <h2>10. Suspending or ending your use</h2>
      <p>
        You can stop using {service} at any time, and delete your account from My account. We may suspend or close an
        account, or remove crawls, if we reasonably believe these terms have been broken, or to protect the service, its
        users or others.
      </p>

      <h2>11. Changes to these terms</h2>
      <p>
        We may update these terms as the service changes or the law requires. The date at the top shows the latest
        version. If we make significant changes, we'll let account holders know. Continuing to use the service after
        changes take effect means you accept them.
      </p>

      <h2>12. General</h2>
      <ul>
        <li>
          These terms are governed by the law of {governingLaw}. You can bring proceedings in the courts of{" "}
          {governingLaw}. If you live in Scotland or Northern Ireland, you can also bring proceedings in your local
          courts.
        </li>
        <li>If any part of these terms is found to be unenforceable, the rest still applies.</li>
        <li>If we don't enforce a term straight away, we can still enforce it later.</li>
        <li>Nobody other than you and us has any rights under these terms.</li>
      </ul>

      <h2>13. Contact</h2>
      <p>
        Questions or complaints: <LegalEmail email={email} />. {operator}, operator of {service}.
      </p>
    </LegalLayout>
  );
}
