import { useEffect, useState } from 'react';
import { Sparkles, RefreshCw, Play, RotateCcw, Sliders, FlaskConical, Cpu } from 'lucide-react';
import { adminRecommendationApi } from '../../../../../../shared/utils/recommendation-sdk';

const AdminRecommendationsPage = () => {
  const [models, setModels] = useState([]);
  const [experiments, setExperiments] = useState([]);
  const [policies, setPolicies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const loadAll = async () => {
    setLoading(true);
    setError('');
    try {
      const [mRes, eRes, pRes] = await Promise.all([
        adminRecommendationApi.listModels(),
        adminRecommendationApi.listExperiments(),
        adminRecommendationApi.listPolicies(),
      ]);
      setModels(mRes?.data?.items || mRes?.items || []);
      setExperiments(eRes?.data?.items || eRes?.items || []);
      setPolicies(pRes?.data?.items || pRes?.items || []);
    } catch (err) {
      setError(err?.normalizedError?.message || err?.message || 'Không thể kết nối Recommendation Service');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handlePromote = async (modelId) => {
    setStatusMsg('');
    try {
      await adminRecommendationApi.promoteModel(modelId);
      setStatusMsg(`Đã promote model ${modelId} thành ACTIVE.`);
      await loadAll();
    } catch (err) {
      setError(err?.normalizedError?.message || 'Promote thất bại');
    }
  };

  const handleRollback = async (modelId) => {
    setStatusMsg('');
    try {
      await adminRecommendationApi.rollbackModel(modelId);
      setStatusMsg(`Đã rollback model ${modelId}.`);
      await loadAll();
    } catch (err) {
      setError(err?.normalizedError?.message || 'Rollback thất bại');
    }
  };

  const handleSavePolicy = async (policy) => {
    setStatusMsg('');
    try {
      await adminRecommendationApi.updatePolicy(policy.placement, {
        max_per_shop: Number(policy.max_per_shop),
        max_per_category: Number(policy.max_per_category),
        bandit_explore_ratio: Number(policy.bandit_explore_ratio),
        min_stock_threshold: Number(policy.min_stock_threshold ?? 1),
        enable_uplift_voucher: Boolean(policy.enable_uplift_voucher),
      });
      setStatusMsg(`Đã lưu Decision Policy cho vị trí ${policy.placement}.`);
      await loadAll();
    } catch (err) {
      setError(err?.normalizedError?.message || 'Cập nhật policy thất bại');
    }
  };

  return (
    <div className="p-6 space-y-6" data-testid="admin-recommendations-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Sparkles className="w-6 h-6 text-indigo-600" />
            Quản trị AI Gợi ý sản phẩm (Recommendation Control Plane)
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Quản lý Model Registry (LightGBM ONNX), A/B Experiments và Decision Layer Policies (HOME / PDP / CART)
          </p>
        </div>
        <button
          type="button"
          onClick={loadAll}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Làm mới
        </button>
      </div>

      {statusMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-medium">
          {statusMsg}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm font-medium">
          {error}
        </div>
      )}

      {/* 1. Model Registry */}
      <section className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm">
        <h2 className="text-lg font-bold text-gray-800 flex items-center gap-2 mb-4">
          <Cpu className="w-5 h-5 text-indigo-600" />
          Model Registry (ONNX Ranker)
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-gray-50 text-gray-600 uppercase text-xs">
              <tr>
                <th className="px-3 py-2.5">Model ID</th>
                <th className="px-3 py-2.5">Version</th>
                <th className="px-3 py-2.5">Placement</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5">Artifact URI</th>
                <th className="px-3 py-2.5 text-right">Hành động</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {models.map((m) => (
                <tr key={m.model_id}>
                  <td className="px-3 py-2.5 font-mono text-xs">{m.model_id}</td>
                  <td className="px-3 py-2.5 font-semibold">{m.version}</td>
                  <td className="px-3 py-2.5">{m.placement}</td>
                  <td className="px-3 py-2.5">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${m.status === 'ACTIVE' ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-700'}`}>
                      {m.status}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-xs text-gray-500 max-w-xs truncate">{m.artifact_uri}</td>
                  <td className="px-3 py-2.5 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => handlePromote(m.model_id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                    >
                      <Play className="w-3 h-3" /> Promote
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRollback(m.model_id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500 text-white text-xs font-semibold hover:bg-amber-600"
                    >
                      <RotateCcw className="w-3 h-3" /> Rollback
                    </button>
                  </td>
                </tr>
              ))}
              {models.length === 0 && !loading && (
                <tr><td colSpan={6} className="px-3 py-6 text-center text-gray-400">Chưa có model nào trong registry.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. Decision Policies */}
      <section className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm">
        <h2 className="text-lg font-bold text-gray-800 flex items-center gap-2 mb-4">
          <Sliders className="w-5 h-5 text-indigo-600" />
          Decision Layer Policies (Diversity Caps & Thompson Sampling Bandit)
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {policies.map((pol, idx) => (
            <div key={pol.placement} className="border border-gray-200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-indigo-700">{pol.placement}</span>
                <span className="text-xs text-gray-400">min_stock: {pol.min_stock_threshold ?? 1}</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <label className="flex flex-col gap-1">
                  <span className="text-gray-600">Max / Shop</span>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={pol.max_per_shop}
                    onChange={(e) => {
                      const next = [...policies];
                      next[idx] = { ...pol, max_per_shop: Number(e.target.value) };
                      setPolicies(next);
                    }}
                    className="border rounded px-2 py-1"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-gray-600">Max / Category</span>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={pol.max_per_category}
                    onChange={(e) => {
                      const next = [...policies];
                      next[idx] = { ...pol, max_per_category: Number(e.target.value) };
                      setPolicies(next);
                    }}
                    className="border rounded px-2 py-1"
                  />
                </label>
                <label className="flex flex-col gap-1 col-span-2">
                  <span className="text-gray-600">Bandit Explore Ratio (0 - 0.5)</span>
                  <input
                    type="number"
                    step="0.05"
                    min={0}
                    max={0.5}
                    value={pol.bandit_explore_ratio}
                    onChange={(e) => {
                      const next = [...policies];
                      next[idx] = { ...pol, bandit_explore_ratio: Number(e.target.value) };
                      setPolicies(next);
                    }}
                    className="border rounded px-2 py-1"
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={() => handleSavePolicy(pol)}
                className="w-full py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
              >
                Lưu Policy {pol.placement}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* 3. A/B Experiments */}
      <section className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm">
        <h2 className="text-lg font-bold text-gray-800 flex items-center gap-2 mb-4">
          <FlaskConical className="w-5 h-5 text-indigo-600" />
          A/B Experiments ({experiments.length})
        </h2>
        {experiments.length === 0 ? (
          <p className="text-sm text-gray-500">Chưa có A/B experiment nào đang chạy (100% traffic đang dùng Active Model).</p>
        ) : (
          <ul className="divide-y divide-gray-100 text-sm">
            {experiments.map((exp) => (
              <li key={exp.experiment_id || exp.id} className="py-2.5 flex items-center justify-between">
                <div>
                  <span className="font-semibold text-gray-900">{exp.name}</span>
                  <span className="ml-2 text-xs text-gray-500">({exp.placement} • split {exp.traffic_split_pct}%)</span>
                </div>
                <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-indigo-100 text-indigo-700">{exp.status}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

export default AdminRecommendationsPage;
