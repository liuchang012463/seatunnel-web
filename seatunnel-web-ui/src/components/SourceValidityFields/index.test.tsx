import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SourceValidityFields from './index';

jest.mock('@/pages/knowledge-management/api', () => ({
  createTimeVariable: jest.fn(),
  fetchTimeVariableList: jest.fn(),
  fetchTimeVariablePage: jest.fn(),
}));
const api = jest.requireMock('@/pages/knowledge-management/api');

test('uses the existing variable name rather than its option ID in the saved filter', async () => {
  api.fetchTimeVariableList.mockResolvedValue({ code: 0, data: [{ value: '42', label: 'lastWeek', description: 'now - 7d' }] });
  const changed = jest.fn();
  function Editor() {
    const [value, setValue] = useState({ enabled: false });
    return React.createElement(SourceValidityFields, { value, fields: [{ name: 'created_at', type: 'DATETIME' }],
      onLoadFields: jest.fn(), onChange: (next) => { setValue(next as any); changed(next); } });
  }
  render(React.createElement(Editor));
  expect(api.fetchTimeVariableList).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('按时间筛选（可选）'));
  fireEvent.click(screen.getByRole('switch'));
  fireEvent.mouseDown(screen.getByLabelText('时间字段'));
  fireEvent.click(await screen.findByText('created_at', { selector: '.ant-select-item-option-content' }));
  fireEvent.click(screen.getByText('高级选项 · 时间变量'));
  fireEvent.mouseDown(screen.getByLabelText('起始时间变量'));
  fireEvent.click(await screen.findByText('lastWeek', { selector: '.ant-select-item-option-content' }));
  await waitFor(() => expect(changed).toHaveBeenLastCalledWith({ enabled: true, fieldName: 'created_at', timeVariable: 'lastWeek' }));
  expect(screen.getByText('created_at >= ${var:lastWeek}')).toBeTruthy();
});

test('reuses only the enabled variable matching the rolling preset', async () => {
  api.fetchTimeVariableList.mockClear();
  api.fetchTimeVariablePage.mockResolvedValue({ code: 0, data: {
    bizData: [{ paramName: 'st_recent_7_days', enabled: true, valueType: 'DYNAMIC',
      expression: 'now-7d', timeFormat: 'yyyy-MM-dd HH:mm:ss' }],
  } });
  const onChange = jest.fn();
  render(React.createElement(SourceValidityFields, {
    value: { enabled: true, fieldName: 'created_at' }, onChange, onLoadFields: jest.fn(),
  }));
  fireEvent.click(screen.getByText('按时间筛选 · 已启用'));
  fireEvent.click(screen.getByRole('button', { name: '近 7 天' }));
  await waitFor(() => expect(onChange).toHaveBeenCalledWith({
    enabled: true, fieldName: 'created_at', timeVariable: 'st_recent_7_days',
  }));
  expect(api.createTimeVariable).not.toHaveBeenCalled();
});

test('asks before adding a reusable preset and keeps the saved filter format', async () => {
  api.fetchTimeVariablePage.mockResolvedValue({ code: 0, data: { bizData: [] } });
  api.createTimeVariable.mockResolvedValue({ code: 0, data: 42 });
  const onChange = jest.fn();
  render(React.createElement(SourceValidityFields, {
    value: { enabled: true, fieldName: 'created_at' }, onChange, onLoadFields: jest.fn(),
  }));
  fireEvent.click(screen.getByText('按时间筛选 · 已启用'));
  fireEvent.click(screen.getByRole('button', { name: '近 30 天' }));
  const confirm = await screen.findByRole('button', { name: '添加并使用' });
  expect(api.createTimeVariable).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  await waitFor(() => expect(api.createTimeVariable).toHaveBeenCalledWith({
    paramName: 'st_recent_30_days', paramDesc: '近 30 天', enabled: true, valueType: 'DYNAMIC',
    timeFormat: 'yyyy-MM-dd HH:mm:ss', expression: 'now-30d', variableSource: 'CUSTOM',
  }));
  expect(onChange).toHaveBeenCalledWith({
    enabled: true, fieldName: 'created_at', timeVariable: 'st_recent_30_days',
  });
});
