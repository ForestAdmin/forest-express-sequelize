import _ from 'lodash';

/*
 * How a record is copied without touching the one given. The only module reading the private state
 * of Sequelize instances: check it when the supported versions change.
 */

// What an instance keeps: its values, those it was loaded with, and which ones changed.
const INSTANCE_STATE = ['dataValues', '_previousDataValues', '_changed'];

/** The values a record holds, before any getter of its model. */
export const valuesOf = (record) => record.dataValues ?? record;

// Sets a value as the object's own, even where a getter of its own stood.
function setOwn(object, name, value) {
  Object.defineProperty(object, name, {
    value,
    writable: true,
    configurable: true,
    enumerable: Object.getOwnPropertyDescriptor(object, name)?.enumerable ?? true,
  });
}

/** A copy of one record, with its getters and methods, sharing the related records it holds. */
export function copyRecord(record) {
  // A record given frozen must not give a frozen copy.
  const properties = _.mapValues(Object.getOwnPropertyDescriptors(record), (descriptor) => (
    'value' in descriptor
      ? { ...descriptor, writable: true, configurable: true }
      : { ...descriptor, configurable: true }
  ));
  const copy = Object.create(Object.getPrototypeOf(record), properties);
  INSTANCE_STATE.filter((name) => record[name]).forEach((name) => {
    copy[name] = _.clone(record[name]);
  });
  return copy;
}

/**
 * Writes a value on a copy, running neither the setters nor the getters of its model. Set as the
 * copy's own, it also stands before a getter of the record's class.
 */
export function writeOnCopy(copy, name, value) {
  if (copy.dataValues && Object.hasOwnProperty.call(copy.dataValues, name)) {
    setOwn(copy.dataValues, name, value);
  }
  setOwn(copy, name, value);
}
