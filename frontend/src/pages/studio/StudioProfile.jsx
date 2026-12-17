import { AstrologerProfileSection } from '../../components/StaffSettings.jsx';
import { useT } from '../../i18n/LangProvider.jsx';

// Studio: the astrologer's public profile (moved out of Account).
export default function StudioProfile() {
  const { t } = useT();
  return (
    <>
      <div className="page-head"><div>
        <p className="crumb">{t('Studio')}</p>
        <h1 className="display">{t('Public profile')}</h1>
        <p className="lede">{t('What clients see on the booking page.')}</p>
      </div></div>
      <AstrologerProfileSection />
    </>
  );
}
