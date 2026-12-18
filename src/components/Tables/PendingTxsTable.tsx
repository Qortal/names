import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Typography,
} from '@mui/material';
import { useAtomValue } from 'jotai';
import { forwardRef } from 'react';
import { TableVirtuoso, TableComponents } from 'react-virtuoso';
import {
  allSortedPendingTxsAtom,
  NameTransactions,
} from '../../state/global/names';
import { Spacer } from 'qapp-core';
import { useTranslation } from 'react-i18next';
import { TFunction } from 'i18next';

const VirtuosoTableComponents: TableComponents<NameTransactions> = {
  Scroller: forwardRef<HTMLDivElement>((props, ref) => (
    <TableContainer component={Paper} {...props} ref={ref} />
  )),
  Table: (props) => (
    <Table
      {...props}
      sx={{ borderCollapse: 'separate', tableLayout: 'fixed' }}
    />
  ),
  TableHead: forwardRef<HTMLTableSectionElement>((props, ref) => (
    <TableHead {...props} ref={ref} />
  )),
  TableRow,
  TableBody: forwardRef<HTMLTableSectionElement>((props, ref) => (
    <TableBody {...props} ref={ref} />
  )),
};

function fixedHeaderContent(t: TFunction) {
  return (
    <TableRow sx={{ backgroundColor: 'background.paper' }}>
      <TableCell>
        {t('core:pending.type', { postProcess: 'capitalizeFirstChar' })}
      </TableCell>
      <TableCell>
        {t('core:pending.info', { postProcess: 'capitalizeFirstChar' })}
      </TableCell>
    </TableRow>
  );
}

function rowContent(row: NameTransactions, t: TFunction) {
  return (
    <>
      <TableCell>{row.type}</TableCell>
      <TableCell>
        {row.type === 'UPDATE_NAME'
          ? t('core:pending.new_name', {
              name: row.newName,
              postProcess: 'capitalizeFirstChar',
            })
          : t('core:pending.name', {
              name: row.name,
              postProcess: 'capitalizeFirstChar',
            })}
      </TableCell>
    </>
  );
}

export const PendingTxsTable = () => {
  const allTxs = useAtomValue(allSortedPendingTxsAtom);
  const { t } = useTranslation(['core']);
  if (allTxs?.length === 0) return null;
  return (
    <>
      <Spacer height="12px" />
      <Typography variant="h6" component="h2" sx={{ px: 2 }}>
        {t('core:pending.title', { postProcess: 'capitalizeFirstChar' })}
      </Typography>
      <Paper
        sx={{
          height: 180,
          width: '100%',
        }}
      >
        <TableVirtuoso
          data={allTxs}
          components={VirtuosoTableComponents}
          fixedHeaderContent={() => fixedHeaderContent(t)}
          itemContent={(_index, row) => rowContent(row, t)}
        />
      </Paper>
    </>
  );
};
