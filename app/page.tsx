import { remember } from "@/app/lib/shortCache";
import type { Metadata } from "next";
import Navigation from "./components/Navigation";
import LoadingScreen from "./components/LoadingScreen";
import Hero from "./components/Hero";
import DropShowcase, { RailShowcase } from "./components/DropShowcase";
import TrendingSection from "./components/TrendingSection";
import Footer from "./components/Footer";
import PersonalizedHome from "./components/PersonalizedHome";
import { getAllProducts } from "./data/products";
import { jsonLdString } from "./lib/jsonLd";
import { getSiteUrl } from "./lib/siteUrl";
import { getSettings } from "./lib/dataStore";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { absolute: "MANGOSTA — Premium Streetwear Clothing Online in India" },
  description:
    "Shop MANGOSTA, an Indian streetwear brand: oversized tees, hoodies, cargos, track pants and jackets. Order online at mangosta.in.",
  alternates: { canonical: "/" },
};

/** Tells search engines the brand's name, address, logo and Instagram. */
function brandJsonLd() {
  const url = getSiteUrl();
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${url}/#website`,
        name: "MANGOSTA",
        alternateName: ["Mangosta Clothing", "mangosta.in"],
        url: `${url}/`,
      },
      {
        "@type": "OnlineStore",
        "@id": `${url}/#store`,
        name: "MANGOSTA",
        alternateName: "Mangosta Clothing",
        description: "Indian streetwear clothing brand.",
        url: `${url}/`,
        logo: `${url}/icon-512.png`,
        sameAs: ["https://www.instagram.com/mangosta_clothing"],
      },
    ],
  };
}

export default async function Home() {
  const products = await getAllProducts();
  const settings = await remember("settings", getSettings);

  // Admin → On the Rail → "Show on phones" OFF:
  //   phones (< 768px)       → Hero carousel only (shown even if the
  //                            Hero carousel itself is switched off)
  //   tablets and computers  → the rail only, no Hero carousel
  const railReplacesHero =
    settings.rail.enabled && !settings.rail.showOnMobile;

  // When the rail is the first section on a screen size (no Hero above
  // it), give it the same top space the Hero keeps for the fixed top bar.
  const railFirstOnPhones =
    settings.rail.enabled &&
    settings.rail.showOnMobile &&
    !settings.hero.enabled;
  const railFirstOnLarger =
    settings.rail.enabled &&
    (railReplacesHero || !settings.hero.enabled);
  const railTopSpace = railFirstOnPhones
    ? "pt-[76px] lg:pt-[50px]"
    : railFirstOnLarger
      ? "md:pt-[76px] lg:pt-[50px]"
      : "";

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(brandJsonLd()) }} />
      <LoadingScreen />
      <Navigation />

      <main id="main-content">
        {railReplacesHero ? (
          <div className="md:hidden">
            <Hero settings={{ ...settings.hero, enabled: true }} />
          </div>
        ) : (
          <Hero settings={settings.hero} />
        )}

        {/* 02 — ON THE RAIL: clothes rail, managed from Admin Settings */}
        <div className={railTopSpace}>
          <RailShowcase
            settings={settings.rail}
            products={products}
          />
        </div>


        {/* 03 — THE DROP: independently managed from Admin Settings */}
        <DropShowcase
          settings={settings.drop}
          products={products}
        />

        {/* Trending products are always sourced from the current product catalog. */}
        <PersonalizedHome products={products} />
        <TrendingSection products={products} />
      </main>

      <Footer />
    </>
  );
}
