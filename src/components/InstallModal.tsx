import { Check, Download, Monitor, Share, Smartphone } from 'lucide-react';
import type { useInstallState } from '../hooks/useInstallState';
import { Modal, ModalClose } from './Modal';

type InstallState = ReturnType<typeof useInstallState>;

interface InstallModalProps {
  open: boolean;
  onClose(): void;
  install: InstallState;
  onInstall(): void;
}

export function InstallModal({ open, onClose, install, onInstall }: InstallModalProps) {
  const { standalone, isIOS, canPrompt } = install;

  return (
    <Modal open={open} onClose={onClose} label="Install Gipfelblick" size="sm">
      <ModalClose onClose={onClose} />
      <div className="modal-scroll">
        {standalone ? (
          <div className="install-done">
            <span className="install-done__icon" aria-hidden="true">
              <Check size={26} />
            </span>
            <p className="modal-eyebrow">Installed</p>
            <h2 className="modal-title">You&rsquo;re all set.</h2>
            <p className="modal-lede">
              Gipfelblick is already running as an app on this device. It opens from your home screen,
              Dock or app list, without the browser bars.
            </p>
            <button type="button" className="btn-primary btn-wide" onClick={onClose}>
              Back to the map
            </button>
          </div>
        ) : (
          <>
            <p className="modal-eyebrow">Get the app</p>
            <h2 className="modal-title">Keep Bavaria in your pocket.</h2>
            <p className="modal-lede">
              Install Gipfelblick to open it from your home screen, Dock or app list. No app store,
              no account.
            </p>

            {canPrompt && (
              <>
                <button type="button" className="btn-primary btn-wide btn-install" onClick={onInstall}>
                  <Download size={17} aria-hidden="true" />
                  Install Gipfelblick
                </button>
                <p className="install-small">Your browser will ask you to confirm. It takes a second.</p>
              </>
            )}

            {isIOS ? (
              <div className="install-block">
                <h3>
                  <Smartphone size={17} aria-hidden="true" />
                  On iPhone or iPad
                </h3>
                <ol className="install-steps">
                  <li>
                    <span className="step-num">1</span>
                    <div>
                      <strong>Tap the Share button in Safari</strong>
                      <p>
                        It looks like a square with an arrow pointing up, usually at the bottom of the
                        screen. <Share size={14} className="inline-icon" aria-hidden="true" />
                      </p>
                    </div>
                  </li>
                  <li>
                    <span className="step-num">2</span>
                    <div>
                      <strong>Scroll down and tap &ldquo;Add to Home Screen&rdquo;</strong>
                      <p>If you do not see it, tap Edit Actions at the bottom of the share sheet.</p>
                    </div>
                  </li>
                  <li>
                    <span className="step-num">3</span>
                    <div>
                      <strong>Tap &ldquo;Add&rdquo;</strong>
                      <p>Gipfelblick appears on your home screen like any other app.</p>
                    </div>
                  </li>
                </ol>
                <p className="install-note">
                  In another browser? Open this page in Safari first. Add to Home Screen is a Safari
                  feature on iPhone and iPad.
                </p>
              </div>
            ) : (
              !canPrompt && (
                <div className="install-block">
                  <h3>
                    <Monitor size={17} aria-hidden="true" />
                    On a computer
                  </h3>
                  <ul className="install-list">
                    <li>
                      <strong>Chrome or Edge:</strong> click the install icon in the address bar (a
                      small screen with a down arrow), or open the browser menu and choose{' '}
                      <em>Install Gipfelblick</em>.
                    </li>
                    <li>
                      <strong>Safari on Mac:</strong> choose <em>File → Add to Dock</em>.
                    </li>
                    <li>
                      <strong>After install:</strong> open Gipfelblick from your Dock, Start menu or
                      app list.
                    </li>
                  </ul>
                </div>
              )
            )}

            {canPrompt && (
              <div className="install-block install-block--compact">
                <h3>
                  <Monitor size={17} aria-hidden="true" />
                  What you get
                </h3>
                <p>
                  A full-screen window or home-screen icon that opens straight into the 3D land.
                  Terrain still loads live from Bavaria&rsquo;s official services, so you need an
                  internet connection when you pick a new place.
                </p>
              </div>
            )}

            <p className="install-note install-note--bottom">
              Tip: The app remembers your last view settings. No sign-in, no tracking, no ads.
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}
