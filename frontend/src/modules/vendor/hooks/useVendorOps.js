import { useCallback, useEffect, useState } from 'react';
import { useStore } from '../../../store.jsx';
import { useCollection } from '../../../shared/hooks/useCollection.js';
import { vendorApi } from '../services/vendor.api.js';

/** Vendor bootstrap: notifications only — vendor data loads per page. */
export function useVendorBootstrap() {
  const { actions } = useStore();
  useEffect(() => {
    actions.loadNotifications();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/** The vendor's own account bundle: profile + agreements + work + money. */
export function useVendorAccount() {
  const [profile, setProfile] = useState(null);
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(true);

  const fail = (k) => (e) => setErrors((prev) => ({ ...prev, [k]: e.message || 'Unavailable' }));

  const agreements = useCollection(vendorApi.agreements, { pick: 'agreements' });
  const assignments = useCollection(vendorApi.assignments, { pick: 'assignments' });
  const requests = useCollection(vendorApi.requests, { pick: 'requests' });
  const deliverables = useCollection(vendorApi.deliverables, { pick: 'deliverables' });
  const payments = useCollection(vendorApi.payments, { pick: 'payments' });

  const reloadProfile = useCallback(async () => {
    try {
      const v = await vendorApi.profile();
      setProfile(v);
      setErrors((prev) => ({ ...prev, profile: undefined }));
    } catch (e) {
      setProfile(null);
      setErrors((prev) => ({ ...prev, profile: e.message || 'Vendor profile unavailable' }));
    }
  }, []);

  useEffect(() => {
    (async () => {
      await Promise.allSettled([
        reloadProfile(),
        agreements.reload(),
        assignments.reload(),
        requests.reload(),
        deliverables.reload(),
        payments.reload(),
      ]);
      setLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveProfile = useCallback(
    async (body) => {
      try {
        await vendorApi.updateProfile(body);
        setProfile((p) => ({ ...(p || {}), ...body }));
        setErrors((prev) => ({ ...prev, profile: undefined }));
        return { ok: true };
      } catch (e) {
        setErrors((prev) => ({ ...prev, profile: e.message || 'Save failed' }));
        return { ok: false, error: e.message };
      }
    },
    [],
  );

  return { profile, saveProfile, reloadProfile, errors, loading, agreements, assignments, requests, deliverables, payments };
}
