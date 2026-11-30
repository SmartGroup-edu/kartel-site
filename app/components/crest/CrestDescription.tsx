// The full description of the coat of arms (bus 179 A; mockup bus/assets/2026-11-30-home-crest-v7-fulltext-APPROVED.html,
// section #description). A server component: the 16 paragraphs are in the prerendered HTML (SEO) and add no script.
// Below the fold, so it cannot be the LCP element. The only client part is the table of contents (scroll-spy).
import { latinMotto } from "../../lib/latin";
import type { CrestDescriptionContent } from "../../content/crestDescription";
import { Orn, crestStyles as s } from "./CrestChrome";
import CrestToc from "./CrestToc";

/** The lede and the closing have no visible heading (large italic); the eight elements, the shield and the colours do. */
const QUIET = new Set(["intro", "closing"]);

export default function CrestDescription({ content }: { content: CrestDescriptionContent }) {
  const { labels, sections } = content;
  return (
    <section className={`${s.s} ${s.d2}`} id="description" aria-labelledby="description-h">
      <Orn />
      <div className={s.wrap}>
        <div className={`${s.sh} ${s.reveal}`} data-reveal="">
          <span className={s.eyebrow}>{labels.eyebrow}</span>
          <h2 className={s.h2} id="description-h">{labels.title}</h2>
          <p>{labels.sub}</p>
        </div>
        <div className={s.ftx}>
          <CrestToc label={labels.toc} items={sections.map(({ id, name, roman }) => ({ id, name, roman }))} />
          <div className={s.ftbody}>
            {sections.map((x) => {
              const quiet = QUIET.has(x.id);
              return (
                <section key={x.id} className={`${s.ftsec} ${x.id === "intro" ? s.ftLede : x.id === "closing" ? s.ftClosing : ""}`} id={`ft-${x.id}`} aria-labelledby={`fth-${x.id}`} data-ftsec={x.id}>
                  {quiet ? (
                    <h3 id={`fth-${x.id}`} className={s.srOnly}>{x.name}</h3>
                  ) : (
                    <>
                      <span className={s.num} aria-hidden="true">{x.roman}</span>
                      <h3 id={`fth-${x.id}`}>{x.name}</h3>
                    </>
                  )}
                  {x.p.map((t, i) => <p key={i}>{latinMotto(t)}</p>)}
                  {!quiet && <a className={s.toTop} href="#description">{labels.toTop}</a>}
                </section>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
