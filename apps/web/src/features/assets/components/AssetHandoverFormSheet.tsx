'use client';

import React from 'react';
import { Check } from 'lucide-react';
import { AssetHandoverRecord, formatAssetDate } from '../types';

const LOGO_SRC = '/logo-payslip.png';
const MIN_VISIBLE_ROWS = 5;

interface AssetHandoverFormSheetProps {
  record: AssetHandoverRecord | null;
  companyName?: string;
}

export default function AssetHandoverFormSheet({
  record,
  companyName = 'Worexa Technologies',
}: AssetHandoverFormSheetProps) {
  const isBlank = !record;
  const displayCompany = companyName?.trim() || 'Worexa Technologies';
  const legalCompanyName = /pvt\.?\s*ltd/i.test(displayCompany)
    ? displayCompany
    : `${displayCompany} Pvt Ltd`;

  const items = record?.items?.length ? record.items : [];
  const rowCount = Math.max(MIN_VISIBLE_ROWS, items.length);
  const paddedRows = Array.from({ length: rowCount }, (_, i) => items[i] ?? null);

  const employeeDisplay = record
    ? [
        record.employee_name,
        record.employee_code ? `(${record.employee_code})` : '',
      ]
        .filter(Boolean)
        .join(' ')
    : '';

  return (
    <div className="asset-handover-print-root">
      <div className={`asset-handover-paper${isBlank ? ' is-blank' : ''}`}>
        {/* ── HEADER ── */}
        <header className="ah-header">
          <div className="ah-logo-wrap">
            <img src={LOGO_SRC} alt={displayCompany} className="ah-logo" />
          </div>
          <div className="ah-title-wrap">
            <div className="ah-company-name">{displayCompany}</div>
            <h1 className="ah-form-title">ASSET HANDOVER FORM</h1>
          </div>
          <div className="ah-badge-wrap">
            <span className="ah-internal-badge">INTERNAL USE ONLY</span>
          </div>
        </header>

        {/* ── HANDOVER PARTICULARS ── */}
        <section className="ah-section">
          <div className="ah-section-bar">HANDOVER PARTICULARS</div>
          <div className="ah-particulars-grid">
            <div className="ah-field-row">
              <div className="ah-field-label">
                Handed Over To (Name)
                <br />
                and Employee Code
              </div>
              <div className="ah-field-box">{employeeDisplay}</div>
            </div>

            <div className="ah-field-row">
              <div className="ah-field-label">
                Contact
                <br />
                Number
              </div>
              <div className="ah-field-box">{record?.contact_number || ''}</div>
            </div>

            <div className="ah-field-row">
              <div className="ah-field-label">Department/Branch</div>
              <div className="ah-field-box">{record?.department_branch || ''}</div>
            </div>

            <div className="ah-field-row">
              <div className="ah-field-label">Handover Date</div>
              <div className="ah-field-box">
                {formatAssetDate(record?.handover_date)}
              </div>
            </div>

            <div className="ah-field-row">
              <div className="ah-field-label">Handed Over By (Name)</div>
              <div className="ah-field-box">{record?.handed_over_by || ''}</div>
            </div>

            <div className="ah-field-row">
              <div className="ah-field-label">
                Return Date
                <br />
                <span className="ah-label-note">(*if needed*)</span>
              </div>
              <div className="ah-field-box">
                {formatAssetDate(record?.return_date)}
              </div>
            </div>
          </div>
        </section>

        {/* ── ASSET DESCRIPTION ── */}
        <section className="ah-section">
          <div className="ah-section-bar">ASSET DESCRIPTION</div>
          <table className="ah-table">
            <colgroup>
              <col style={{ width: '15%' }} />
              <col style={{ width: '22%' }} />
              <col style={{ width: '14%' }} />
              <col style={{ width: '9.5%' }} />
              <col style={{ width: '10.75%' }} />
              <col style={{ width: '10.75%' }} />
              <col style={{ width: '18%' }} />
            </colgroup>
            <thead>
              <tr>
                <th rowSpan={2}>Serial No</th>
                <th rowSpan={2} className="ah-th-desc">
                  Item
                  <br />
                  Description
                </th>
                <th rowSpan={2}>Model</th>
                <th rowSpan={2}>Quantity</th>
                <th colSpan={2} className="ah-th-status">
                  Item Handover Status
                </th>
                <th rowSpan={2}>Remark</th>
              </tr>
              <tr>
                <th className="ah-sub-th ah-sub-left">Permanent</th>
                <th className="ah-sub-th ah-sub-right">Temporary</th>
              </tr>
            </thead>
            <tbody>
              {paddedRows.map((item, idx) => (
                <tr key={idx}>
                  <td className="ah-cell-mono">{item?.serial_no || ''}</td>
                  <td className="ah-cell-left">{item?.item_description || ''}</td>
                  <td className="ah-cell-left">{item?.model || ''}</td>
                  <td className="ah-cell-center">
                    {item ? String(item.quantity ?? 1) : ''}
                  </td>
                  <td className="ah-cell-center ah-cell-perm">
                    {item ? (
                      <span
                        className={`ah-checkbox ${
                          item.handover_status === 'permanent' ? 'is-checked' : ''
                        }`}
                        aria-label={
                          item.handover_status === 'permanent'
                            ? 'Permanent'
                            : 'Not permanent'
                        }
                      >
                        {item.handover_status === 'permanent' && (
                          <Check size={11} strokeWidth={3} />
                        )}
                      </span>
                    ) : null}
                  </td>
                  <td className="ah-cell-center ah-cell-temp">
                    {item ? (
                      <span
                        className={`ah-checkbox ${
                          item.handover_status === 'temporary' ? 'is-checked' : ''
                        }`}
                        aria-label={
                          item.handover_status === 'temporary'
                            ? 'Temporary'
                            : 'Not temporary'
                        }
                      >
                        {item.handover_status === 'temporary' && (
                          <Check size={11} strokeWidth={3} />
                        )}
                      </span>
                    ) : null}
                  </td>
                  <td className="ah-cell-left">{item?.remark || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* ── HANDOVER ACKNOWLEDGEMENT ── */}
        <section className="ah-ack-section">
          <h2 className="ah-ack-title">
            ASSETS HANDOVER ACKNOWLEDGEMENT AND DECLARATION BY REQUESTER
          </h2>
          <p className="ah-declaration">
            I hereby acknowledge the receipt of the{' '}
            <strong>above-mentioned asset(s) in good working order</strong> and
            that they will remain in my possession{' '}
            <strong>during my service at {legalCompanyName}</strong>. I hereby
            assure that I will{' '}
            <strong>take good care of the assets</strong> to the best possible
            extent. I acknowledge that the items handed over are{' '}
            <strong>my responsibility until I turn them back in</strong>. If the{' '}
            <strong>assets are stolen, lost, or damaged</strong> while in my
            care, I will be responsible for replacing them at my own cost.
          </p>

          <div className="ah-sign-grid">
            <div className="ah-sign-field">
              <span className="ah-sign-label">Signature :</span>
              <span className="ah-sign-value">
                {record?.requester_signature || ''}
              </span>
            </div>
            <div className="ah-sign-field">
              <span className="ah-sign-label">Name :</span>
              <span className="ah-sign-value">
                {record?.requester_name || ''}
              </span>
            </div>
            <div className="ah-sign-field">
              <span className="ah-sign-label">Date :</span>
              <span className="ah-sign-value">
                {formatAssetDate(record?.requester_ack_date)}
              </span>
            </div>
          </div>

          <div className="ah-authority-row">
            <span className="ah-authority-label">
              Signature of Issuing/Approval Authority:
            </span>
            <span className="ah-authority-value">
              {record?.issuing_authority_signature ||
                record?.issuing_authority_name ||
                ''}
            </span>
          </div>
        </section>

        {/* ── RETURNING ACKNOWLEDGEMENT ── */}
        <section className="ah-return-section">
          <h2 className="ah-ack-title">
            ASSETS RETURNING ACKNOWLEDGEMENT AND DECLARATION BY REQUESTER
          </h2>
          <div className="ah-return-box">
            <div className="ah-sign-grid is-boxed">
              <div className="ah-sign-field">
                <span className="ah-sign-label">Signature :</span>
                <span className="ah-sign-value">
                  {record?.return_requester_signature || ''}
                </span>
              </div>
              <div className="ah-sign-field">
                <span className="ah-sign-label">Name :</span>
                <span className="ah-sign-value">
                  {record?.return_requester_name || ''}
                </span>
              </div>
              <div className="ah-sign-field">
                <span className="ah-sign-label">Date :</span>
                <span className="ah-sign-value">
                  {formatAssetDate(record?.return_requester_date)}
                </span>
              </div>
            </div>
          </div>

          <div className="ah-office-label">for office use only</div>

          <div className="ah-office-box">
            <div className="ah-office-col ah-office-received">
              <span className="ah-sign-label">Asset Received by:</span>
              <span className="ah-sign-value">
                {record?.asset_received_by || ''}
              </span>
            </div>
            <div className="ah-office-col ah-office-remarks">
              <span className="ah-sign-label">Remarks:</span>
              <span className="ah-sign-value">
                {record?.return_remarks || ''}
              </span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
