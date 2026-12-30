import { Modal, ModalClose } from './Modal';

interface HelpModalProps {
  open: boolean;
  onClose(): void;
}

export function HelpModal({ open, onClose }: HelpModalProps) {
  return (
    <Modal open={open} onClose={onClose} label="How Gipfelblick works" size="md">
      <ModalClose onClose={onClose} />
      <div className="modal-scroll">
        <p className="modal-eyebrow">How it works</p>
        <h2 className="modal-title">Bavaria on a map, and in 3D.</h2>
        <p className="modal-lede">
          Gipfelblick opens as an official map of Bavaria that you can drag and zoom like any other
          map. Switch <strong>3D</strong> on when you want to tilt, spin and lift the land. Aerial
          photos, LiDAR relief and old survey maps lie on top of the same ground, and the height
          colours can be switched on or off over any of them on the map, or on the 3D land.{' '}
          <strong>Monuments</strong> adds official Bodendenkmäler and Naturdenkmäler over every
          map. A <strong>Target</strong> button puts a crosshair in the middle of the view and shows
          that spot&rsquo;s data while you move the map or the 3D land. There is one mode: every
          tool is always there.
        </p>

        <ol className="help-steps">
          <li>
            <span className="step-num">1</span>
            <div>
              <h3>Pick a place</h3>
              <p>
                Search for a town, mountain or lake, tap a suggestion, click a city or summit
                marker, or use <strong>Pick on map</strong> in the sidebar. Each choice drops a
                temporary pin with its spot card (see step 3). Use the{' '}
                <strong>+</strong> and <strong>−</strong> buttons or your mouse wheel to zoom right
                in, and drag to move across the whole state. &ldquo;Near me&rdquo; asks your device
                for its location once and does not save it.
              </p>
            </div>
          </li>
          <li>
            <span className="step-num">2</span>
            <div>
              <h3>Pick a map type, or compare two</h3>
              <p>
                <strong>Aerial photo</strong>, <strong>LiDAR relief</strong> and{' '}
                <strong>Historical map</strong> all show the same ground. Press{' '}
                <strong>Compare</strong> to see two of them side by side: pull the line in the middle
                left or right to change what each side shows. <strong>Height colours</strong> adds a
                colour scale and contour lines; they are off while you compare.{' '}
                <strong>Monuments</strong> shows known archaeological sites (Bodendenkmäler) and
                protected natural monuments (Naturdenkmäler) over any map type, in Compare and on
                the 3D land. Press <strong>Target</strong> to put a crosshair in the middle of the
                map or the 3D land and read that spot without clicking it.
              </p>
            </div>
          </li>
          <li>
            <span className="step-num">3</span>
            <div>
              <h3>Read heights and go 3D</h3>
              <p>
                Click, hold or right-click the map (long-press on a touch screen) to drop a
                temporary pin. A card opens with that spot&rsquo;s official height, coordinates,
                nearest place and, with <strong>Monuments</strong> on, the official Boden- or
                Naturdenkmal record. Search results, summits and town labels open as named
                temporary pins too. There is no main pin: close the card to clear the pin. Press{' '}
                <strong>3D</strong> to lift the land around the middle of the 2D map. In 3D, hold
                or click the ground to open the same spot card. Drag with one finger or the left
                mouse button, or use <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd>, to move
                the land. Pinch or scroll to zoom, and twist with two fingers, right-drag or use
                the arrow keys to turn. Double-click or double-tap a spot to zoom to it. Press{' '}
                <strong>Map</strong> to go back. With <strong>Target</strong> on, the card sits
                under the crosshair and follows the middle of the map or the 3D land; in 3D it stops
                the automatic spin so the spot stays still. Use <strong>Measure</strong> on the map
                to click a spot, a line or a shape and read its height, distance, climb, height
                profile or area. Drag any point to move it, and point at or drag along a height
                profile to read the distance and height there.
              </p>
            </div>
          </li>
          <li>
            <span className="step-num">4</span>
            <div>
              <h3>Keep artifacts and download areas</h3>
              <p>
                Save a location, a measurement or a map comparison as an <strong>artifact</strong>{' '}
                in a project. Your projects and artifacts show on the left side of the map. Press{' '}
                <strong>Save</strong> and tick <strong>Download this area too</strong> to keep the
                official heights and the map images of this section on your device: its 2D map,
                height colours and 3D land then open faster and work offline. You can also download
                the current area from <strong>View settings</strong>.
              </p>
            </div>
          </li>
        </ol>

        <section className="use-block" aria-label="Ways to use it">
          <h3 className="help-subhead">Ways to use it</h3>
          <div className="use-grid">
            <article className="use-tile">
              <h3>Hiking</h3>
              <p>
                Zoom in close to see summit markers with names and heights. Tap one to open it as a
                named temporary pin.{' '}
                <strong>Aerial photo</strong> shows paths, woods and open fields, and{' '}
                <strong>Height colours</strong> show the ups and downs of the climb.
              </p>
            </article>
            <article className="use-tile">
              <h3>Relic hunting</h3>
              <p>
                Switch to <strong>LiDAR relief</strong> with height colours on and zoom in. Contour
                lines and height labels reveal small earthworks, old trackways and building
                platforms. Compare with the <strong>Historical map</strong> to tell what is old.
              </p>
            </article>
            <article className="use-tile">
              <h3>Compare map types</h3>
              <p>
                Press <strong>Compare</strong> and pull the divider. Put <strong>LiDAR relief</strong>{' '}
                on one side and <strong>Aerial photo</strong> or the <strong>Historical map</strong>{' '}
                on the other. Press <strong>Save</strong> in the compare bar to keep the comparison as
                an artifact.
              </p>
            </article>
            <article className="use-tile">
              <h3>Measure</h3>
              <p>
                Press <strong>Measure</strong> and click the map to add points. Drag any point to
                move it. One point reads the official height of that spot. In{' '}
                <strong>Distance</strong> mode a line gives the length, the climb and descent, a
                height profile that you can point at or drag along to read the distance and height
                there, the straight-line distance, the bearing and the average slope. In{' '}
                <strong>Area</strong> mode a closed shape shows its size, edge length, and
                north–south and east–west size. <strong>Undo</strong>, <strong>Clear</strong> or{' '}
                <strong>Esc</strong> take points away.
              </p>
            </article>
            <article className="use-tile">
              <h3>Save, share and projects</h3>
              <p>
                <strong>Projects</strong> keeps your artifacts, like folders in Google Earth. Press{' '}
                <strong>Save</strong> in the measure panel or the compare bar, or save the current
                location from Projects. Everything stays in this browser. <strong>Link</strong> (or{' '}
                <strong>Copy link</strong> in Projects) copies a link that reopens the same map with
                the measurement, comparison or saved location shown.
              </p>
            </article>
          </div>
        </section>

        <div className="help-grid">
          <section className="info-tile">
            <h3>What is LiDAR?</h3>
            <p>
              LiDAR is a laser scanner. A survey aircraft flies over Bavaria and sends many tiny light
              pulses to the ground. The time each pulse takes to come back gives a height. Bavaria&rsquo;s
              surveying agency turns millions of these measurements into a 1-meter terrain model
              called <strong>DGM1</strong>. That model shapes the land you see here.
            </p>
          </section>

          <section className="info-tile">
            <h3>What am I looking at?</h3>
            <p>
              <strong>Aerial photo</strong> shows official DOP20 pictures.{' '}
              <strong>LiDAR relief</strong> shows the official hillshade of the terrain model in
              grey on the 2D map and on the 3D land, where sharp 1024-pixel tiles show slopes,
              earthworks and summits in close detail. <strong>Historical map</strong> shows old survey maps: Positionsblätter from
              1817–1841 when zoomed out, and the detailed Uraufnahme parcel maps from 1808–1864 when
              zoomed in close. <strong>Height colours</strong> is a layer that can be switched on or
              off over any surface on the 2D map, and on the 3D land. It stretches one natural ramp
              across the heights in view, from green valleys through meadow and warm earth to
              brown and grey rock, and adds contour lines — lines that join points of equal
              height. In 3D, turn the colours off to pick another surface, because the colours cover
              the land there. <strong>Monuments</strong> adds two official layers: red areas for
              known Bodendenkmäler (archaeological sites) and yellow marks for Naturdenkmäler
              (natural monuments such as old trees, rocks and springs). Yellow triangles are
              point Naturdenkmäler; yellow outlined areas are area Naturdenkmäler. With Monuments
              on, the spot card shows the official record of the monument or area under the pin or
              the target.
            </p>
          </section>

          <section className="info-tile">
            <h3>City and summit markers</h3>
            <p>
              City names mark 1,200 towns and cities of Bavaria, like on common map apps. Only the
              largest show far out; more names appear as you zoom in, and overlapping names are
              left out. Click or tap a name to open that city as a named temporary pin. Summit
              dots with names and heights from OpenStreetMap appear only when you are zoomed in
              close; tap one to open the summit as a named temporary pin. Heights in the official
              terrain may differ slightly from OpenStreetMap values.
            </p>
          </section>

          <section className="info-tile">
            <h3>Downloaded areas and 3D</h3>
            <p>
              A downloaded area keeps the official heights and the aerial, LiDAR and historical
              images of one map section on your device. Its 2D map, height colours and 3D land
              then open faster later and work offline. The 3D land shows a wide window of 5, 8 or
              12 km across, so hills stay in view while you spin, tilt and zoom.
              In 3D, <strong>Natural</strong> shows heights at true scale. <strong>Clear</strong>{' '}
              stretches them ×1.6 and <strong>Bold</strong> ×2.5, so slopes are easier to see. Beige
              areas lie outside Bavaria, where the official data stops.
            </p>
          </section>
        </div>

        <div className="kbd-card">
          <h3>On a keyboard in 3D</h3>
          <p>
            <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> move · <kbd>←</kbd> <kbd>→</kbd>{' '}
            turn · <kbd>↑</kbd> <kbd>↓</kbd> tilt · <kbd>+</kbd>{' '}
            <kbd>−</kbd> zoom · <kbd>Enter</kbd> read the center · <kbd>Space</kbd> spin ·{' '}
            <kbd>0</kbd> reset · <kbd>Esc</kbd> close measure
          </p>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn-primary" onClick={onClose}>
            Start exploring
          </button>
        </div>
      </div>
    </Modal>
  );
}
