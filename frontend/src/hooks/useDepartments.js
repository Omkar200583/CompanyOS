import { useCallback, useEffect, useState } from 'react';
import { DEPARTMENTS, departmentsApi, groupCatalogByDepartment } from '../services/departments.service.js';

/**
 * Loads the live service catalog grouped into the ten CompanyOS departments,
 * plus department case records when the backend exposes them.
 */
export function useDepartments() {
  const [groups, setGroups] = useState(() => DEPARTMENTS.map((d) => ({ ...d, services: [] })));
  const [catalog, setCatalog] = useState([]);
  const [cases, setCases] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [catalogUnavailable, setCatalogUnavailable] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const services = await departmentsApi.listServices();
      setCatalog(services);
      setGroups(groupCatalogByDepartment(services));
      setCatalogUnavailable(false);
    } catch (e) {
      setCatalogUnavailable(true);
      // Departments themselves are static; only the live catalog is missing.
      setError(e.message || 'Service catalog unavailable');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const loadCases = useCallback(async (department) => {
    try {
      const list = await departmentsApi.listCases(department);
      setCases(list);
      setError('');
    } catch (e) {
      setCases([]);
      setError(e.message || 'Department cases unavailable');
    }
  }, []);

  return { groups, catalog, cases, error, loading, catalogUnavailable, reload: load, loadCases };
}
