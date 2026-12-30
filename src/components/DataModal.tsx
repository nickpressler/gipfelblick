import { ExternalLink, ShieldCheck } from 'lucide-react';
import { Modal, ModalClose } from './Modal';

interface DataModalProps {
  open: boolean;
  onClose(): void;
  loadedAt: Date | null;
}

function linkProps(href: string) {
  return { href, target: '_blank', rel: 'noopener noreferrer' as const };
}

export function DataModal({ open, onClose, loadedAt }: DataModalProps) {
  return (
    <Modal open={open} onClose={onClose} label="Official data and credits" size="md">
      <ModalClose onClose={onClose} />
      <div className="modal-scroll">
        <p className="modal-eyebrow">Data &amp; sources</p>
        <h2 className="modal-title">Official data, openly shared.</h2>
        <p className="modal-lede">
          Every height, photo, old map and monument overlay in Gipfelblick comes live from official
          Bavarian open data: the <strong>Bayerische Vermessungsverwaltung</strong>, the{' '}
          <strong>Bayerisches Landesamt für Denkmalpflege</strong> and the{' '}
          <strong>Bayerisches Landesamt für Umwelt</strong>. Summit names and heights come from
          OpenStreetMap. No account, key or payment is needed.
        </p>

        <div className="source-list">
          <section className="source-row">
            <span className="source-tag">3D land &amp; heights</span>
            <div>
              <h3>DGM1 terrain model · 1 m grid</h3>
              <p>
                Official ground heights from LiDAR laser scanning, loaded through the public{' '}
                <strong>Höhendienst</strong> height service. Used for the 3D land, the colored
                height overlay on the 2D map, the range of heights, and the height at the pin.
                Values arrive in meters above sea level rounded to 0.1 m; the app shows whole
                meters. The app asks for heights through its own small helper at{' '}
                <strong>/api/elevation/list</strong> (or a public helper of the same kind), so it
                also works on hosts that the official service does not allow.
              </p>
              <a {...linkProps('https://geodatenonline.bayern.de/geodatenonline/seiten/dienste/rest_hoehe.html')}>
                About the height service <ExternalLink size={12} aria-hidden="true" />
              </a>
            </div>
          </section>

          <section className="source-row">
            <span className="source-tag">Aerial photo</span>
            <div>
              <h3>DOP20 digital orthophoto</h3>
              <p>
                Official aerial imagery of Bavaria from the public DOP20 web map service. Shown on
                the 2D map as 512-pixel map tiles and draped over the 3D land as sharp 1024-pixel
                tiles: 5 × 5 across the view on larger desktops, 4 × 4 on smaller screens and
                3 × 3 on phones, with a quick 512-pixel image shown first.
              </p>
            </div>
          </section>

          <section className="source-row">
            <span className="source-tag">Relief image</span>
            <div>
              <h3>Geländerelief (DGM hillshade)</h3>
              <p>
                Official high-resolution oblique hillshade derived from the LiDAR terrain model.{' '}
                On the 2D map and on the 3D land, <strong>LiDAR relief</strong> shows this hillshade
                as it is, in grey, so slopes, earthworks and summits read at a glance. In 3D it
                is drawn on sharp 1024-pixel tiles (5 × 5 across the view on larger desktops,
                4 × 4 on smaller screens and 3 × 3 on phones) over a quick 512-pixel image. When{' '}
                <strong>Height colours</strong> is on, the hillshade lies under a natural colour
                ramp (green valleys to rock summits) for depth. On the 2D map,{' '}
                <strong>Height colours</strong> lays a coloured relief with contour lines over
                the hillshade, and the switch turns it off to show the bare relief. The natural
                ramp runs from green valleys through meadow, olive and warm earth to brown and
                grey rock, and is the same on the 2D map and in 3D.
              </p>
            </div>
          </section>

          <section className="source-row">
            <span className="source-tag">Historical maps</span>
            <div>
              <h3>Historische Karten · Positionsblätter &amp; Uraufnahme</h3>
              <p>
                Official historical survey maps of Bavaria from the public{' '}
                <strong>Historische Karten</strong> web map service. Wider views show the
                Positionsblätter (1817–1841, 1:25,000). Zoomed-in and Close-up views show the
                Uraufnahme parcel maps (1808–1864), with old buildings, paths and field boundaries.
              </p>
              <a {...linkProps('https://www.ldbv.bayern.de/produkte/dienste/ba_hilfe/funktionen/zeitreise.html')}>
                About the historical maps <ExternalLink size={12} aria-hidden="true" />
              </a>
            </div>
          </section>

          <section className="source-row">
            <span className="source-tag">Monuments</span>
            <div>
              <h3>Bodendenkmäler · BLfD</h3>
              <p>
                Known archaeological sites in the Bavarian Denkmalliste, from the public{' '}
                <strong>Denkmal-Daten</strong> web map service of the Bayerisches Landesamt für
                Denkmalpflege (layer <em>bodendenkmalO</em>). When <strong>Monuments</strong> is on,
                they show as red areas with a coloured outline over every 2D map, in Compare and on
                the 3D land. A spot card on a site also shows the official record (description,
                Aktennummer and Verfahrensstand) from the feature info of the same layer. The map
                shows known sites only; a monument can exist without being mapped, and the map is
                not a substitute for official advice.
              </p>
              <a {...linkProps('https://denkmal.bayern.de/')}>
                Bayerischer Denkmal-Atlas <ExternalLink size={12} aria-hidden="true" />
              </a>
            </div>
          </section>

          <section className="source-row">
            <span className="source-tag">Monuments</span>
            <div>
              <h3>Naturdenkmäler · LfU Bayern</h3>
              <p>
                Protected natural monuments such as old trees, rock groups, springs and waterfalls,
                from the public <strong>Schutzgebiete des Naturschutzes</strong> web map service of
                the Bayerisches Landesamt für Umwelt (layers <em>naturdenkmal_flaechig</em> and{' '}
                <em>naturdenkmal_punktfoermig</em>). When <strong>Monuments</strong> is on, they
                show as yellow areas and triangles over every 2D map, in Compare and on the 3D land.
                Yellow triangles are point Naturdenkmäler; yellow outlined areas are area
                Naturdenkmäler. A spot card on one also shows its official record (name, ID,
                Schutzstatus and area size) from the feature info of the same layers. The data is
                updated twice a year.
              </p>
              <a
                {...linkProps(
                  'https://www.lfu.bayern.de/natur/schutzgebiete/schutzgebietsabgrenzungen/index.htm',
                )}
              >
                About the protected areas <ExternalLink size={12} aria-hidden="true" />
              </a>
            </div>
          </section>

          <section className="source-row">
            <span className="source-tag">Overview map</span>
            <div>
              <h3>Webkarte Grau Bayern · WMTS</h3>
              <p>
                Official grayscale overview map used for picking a spot. Attribution:{' '}
                <em>Datenquellen: Bayerische Vermessungsverwaltung, GeoBasis-DE / BKG 2021/2023
                (Daten verändert)</em>.
              </p>
            </div>
          </section>

          <section className="source-row">
            <span className="source-tag">Place search</span>
            <div>
              <h3>Photon &amp; OpenStreetMap</h3>
              <p>
                Search beyond the hand-picked guide uses Photon by komoot with data © OpenStreetMap
                contributors (ODbL). Spot cards also use Photon&rsquo;s reverse lookup for the nearest
                place name. &ldquo;All {`27`} places&rdquo; and featured cards are curated by
                Gipfelblick.
              </p>
            </div>
          </section>

          <section className="source-row">
            <span className="source-tag">Summit markers</span>
            <div>
              <h3>OpenStreetMap summits (ODbL)</h3>
              <p>
                Summit markers show named summits in Bavaria with an elevation tag, taken from{' '}
                <strong>OpenStreetMap</strong> and stored as a small list in the app. © OpenStreetMap
                contributors, available under the Open Database License (ODbL).
              </p>
            </div>
          </section>
        </div>

        <div className="license-card">
          <div className="license-card__head">
            <ShieldCheck size={18} aria-hidden="true" />
            <h3>License &amp; attribution</h3>
          </div>
          <p className="license-quote">
            Geobasisdaten: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de (Daten
            verändert), Lizenz: CC BY 4.0
          </p>
          <p>
            We change the official data in these ways: pictures and historical maps are compressed as
            JPEG, shown as map tiles and sharp 3D tiles, the relief image is tinted with height
            colours and contour lines are added when Height colours is on, areas outside Bavaria are
            marked as beige paper, and heights can be stretched for visibility.
          </p>
          <p>
            <strong>Bodendenkmäler:</strong> © BLfD, CC BY-ND 4.0. Shown unchanged as an overlay and
            spot card text from the official web map service.
          </p>
          <p>
            <strong>Naturdenkmäler:</strong> Datenquelle: Bayerisches Landesamt für Umwelt,
            lfu.bayern.de, CC BY 4.0. Shown unchanged as an overlay and spot card text from the
            official web map service.
          </p>
          <div className="license-links">
            <a {...linkProps('https://www.geodaten.bayern.de/odd/m/3/html/nutzungsbedingungen.html')}>
              Usage terms <ExternalLink size={12} aria-hidden="true" />
            </a>
            <a {...linkProps('https://creativecommons.org/licenses/by/4.0/')}>
              CC BY 4.0 <ExternalLink size={12} aria-hidden="true" />
            </a>
            <a {...linkProps('https://creativecommons.org/licenses/by-nd/4.0/')}>
              CC BY-ND 4.0 <ExternalLink size={12} aria-hidden="true" />
            </a>
            <a {...linkProps('https://geodaten.bayern.de/opengeodata/')}>
              Open Data Bayern <ExternalLink size={12} aria-hidden="true" />
            </a>
            <a {...linkProps('https://atlas.bayern.de/')}>
              BayernAtlas <ExternalLink size={12} aria-hidden="true" />
            </a>
            <a {...linkProps('https://www.openstreetmap.org/copyright')}>
              OpenStreetMap <ExternalLink size={12} aria-hidden="true" />
            </a>
          </div>
        </div>

        <p className="disclaimer">
          Gipfelblick is an independent viewer and not an official product of the Bavarian Surveying
          Administration. Official heights use the German height reference DHHN2016. Terrain loaded:{' '}
          {loadedAt ? loadedAt.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : 'not yet'}.
        </p>

        <div className="modal-actions">
          <button type="button" className="btn-primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}
