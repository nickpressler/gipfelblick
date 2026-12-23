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
        <h2 className="modal-title">Bavaria in 3D, made simple.</h2>
        <p className="modal-lede">
          Gipfelblick turns official laser-scan measurements into a piece of land you can turn, zoom
          and explore. You can lay aerial photos, LiDAR relief and old survey maps over the same 3D
          ground.
        </p>

        <ol className="help-steps">
          <li>
            <span className="step-num">1</span>
            <div>
              <h3>Pick a place</h3>
              <p>
                Search for a town, mountain or lake, tap a suggestion, or choose any spot on the map.
                &ldquo;Near me&rdquo; asks your device for its location once and does not save it.
              </p>
            </div>
          </li>
          <li>
            <span className="step-num">2</span>
            <div>
              <h3>Look around</h3>
              <p>
                Drag to spin the land. Pinch or scroll to zoom. Use the <strong>View</strong> button
                to change the area, the surface, or how strongly heights stand out.
              </p>
            </div>
          </li>
          <li>
            <span className="step-num">3</span>
            <div>
              <h3>Tap the ground</h3>
              <p>
                Click or tap anywhere on the 3D land to read its official height in meters above sea
                level. A small pin marks the spot. Tap the × on its label to remove it.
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
                See the climb before you go. <strong>Height colors</strong> show the ups and downs of
                the land, and <strong>Aerial photo</strong> shows paths, woods and open fields.
              </p>
            </article>
            <article className="use-tile">
              <h3>Relic hunting</h3>
              <p>
                <strong>LiDAR relief</strong> shows small earthworks, old trackways and field edges
                that are hard to see on the ground. Compare it with{' '}
                <strong>Historical map</strong> to find where older paths and buildings stood.
              </p>
            </article>
            <article className="use-tile">
              <h3>Archaeology</h3>
              <p>
                Look for mounds, ditches and abandoned field systems in{' '}
                <strong>LiDAR relief</strong>, then open <strong>Historical map</strong> for the
                19th-century survey. Always ask the landowner and follow local rules before you dig
                or detect.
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
              <strong>Aerial photo</strong> puts an official DOP20 picture on the 3D land.{' '}
              <strong>LiDAR relief</strong> uses the official hillshade of the terrain model, tinted by
              height. <strong>Historical map</strong> shows old survey maps: Positionsblätter from
              1817–1841 in wider views, and the more detailed Uraufnahme parcel maps from 1808–1864 in
              Close-up. <strong>Height colors</strong> stretches a low (deep green) to high (cream)
              ramp across the heights in view and adds thin contour lines — lines that join points
              of equal height.
            </p>
          </section>

          <section className="info-tile">
            <h3>True heights or stretched?</h3>
            <p>
              <strong>Natural</strong> shows heights at true scale. <strong>Clear</strong> stretches
              them ×1.6 and <strong>Bold</strong> ×2.5, so slopes are easier to see. The small note in
              View settings always tells you which one is active.
            </p>
          </section>

          <section className="info-tile">
            <h3>Beige areas</h3>
            <p>
              Official data stops at the state border. If a view reaches beyond Bavaria, those edges
              are shown as warm beige paper. They are not part of the model and cannot be measured.
              Old maps also leave some sheets empty: those spots stay lightly shaded.
            </p>
          </section>
        </div>

        <div className="kbd-card">
          <h3>On a keyboard</h3>
          <p>
            <kbd>←</kbd> <kbd>→</kbd> turn · <kbd>↑</kbd> <kbd>↓</kbd> tilt · <kbd>+</kbd>{' '}
            <kbd>−</kbd> zoom · <kbd>Enter</kbd> read the center · <kbd>Space</kbd> spin ·{' '}
            <kbd>0</kbd> reset · <kbd>Esc</kbd> clear pin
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
