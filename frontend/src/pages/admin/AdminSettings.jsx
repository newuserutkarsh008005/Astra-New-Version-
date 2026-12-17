import { ScheduleSection } from '../../components/StaffSettings.jsx';
import { useT } from '../../i18n/LangProvider.jsx';

// Admin: booking schedule, price and policy configuration (POST /admin/config).
export default function AdminSettings() {
  const { t } = useT();
  return (
    <>
      <div className="page-head"><div>
        <p className="crumb">{t('Administration')}</p>
        <h1 className="display">{t('Booking settings')}</h1>
        <p className="lede">{t('Slot times, price and booking window. Changes apply to new bookings.')}</p>
      </div></div>
      <ScheduleSection />
    </>
  );
}
