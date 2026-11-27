import React from 'react';
import BatchParams from '@/pages/batch-link-up/config/multi/components/MultiWorkflowParamConfig';
import { DEFAULT_FORM_VALUES as batchDefaults } from '@/pages/batch-link-up/config/multi/config';
import StreamParams from '@/pages/stream-link-up/config/multi/components/MultiWorkflowParamConfig';
import { DEFAULT_FORM_VALUES as streamDefaults } from '@/pages/stream-link-up/config/multi/config';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Form } from 'antd';

const persistedDefaults = {
  fetchSize: 8000, splitSize: 8096, schemaSaveMode: 'CREATE_SCHEMA_WHEN_NOT_EXIST',
  dataSaveMode: 'APPEND_DATA', batchSize: 10000, enableUpsert: true, fieldIde: 'ORIGINAL',
};

test.each([
  ['batch JDBC', BatchParams, batchDefaults, { connectorType: 'JDBC' }, {}],
  ['MySQL CDC', StreamParams, streamDefaults, { pluginName: 'MySQL-CDC' }, { startupMode: 'initial' }],
  ['PostgreSQL CDC', StreamParams, streamDefaults, { pluginName: 'PostgreSQL-CDC' }, {
    startupMode: 'initial', slotName: 'fixture_slot', publicationName: 'fixture_pub',
  }],
] as const)('%s preserves registered form fields when advanced settings have never opened', async (
  _name, ParamConfig, defaults, sourceType, extraFields,
) => {
  const onFinish = jest.fn();
  render((
    <Form initialValues={{ ...defaults, ...extraFields }} onFinish={onFinish}>
      <ParamConfig sourceType={sourceType} advancedOpen={false} onAdvancedOpenChange={jest.fn()} />
      <button type="submit">保存</button>
    </Form>
  ));
  expect(screen.getByRole('button', { name: '高级配置' }).getAttribute('aria-expanded')).toBe('false');
  fireEvent.submit(screen.getByRole('button', { name: '保存' }).closest('form')!);
  await waitFor(() => expect(onFinish).toHaveBeenCalledWith(expect.objectContaining({
    ...persistedDefaults, ...extraFields,
  })));
});
